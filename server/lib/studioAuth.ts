import crypto from "crypto";
import fs from "fs";
import path from "path";

export interface GeminiKeyStatus {
  configured: boolean;
  source: "saved" | "env" | "none";
  maskedKey: string | null;
  envConfigured: boolean;
  hasSavedKey: boolean;
}

interface StoredAdmin {
  username: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

interface EncryptedSecret {
  iv: string;
  tag: string;
  data: string;
}

interface StudioConfigFile {
  version: 1;
  tokenVersion: number;
  admin?: StoredAdmin;
  geminiKeyEnc?: EncryptedSecret;
}

const TOKEN_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const USERNAME_RE = /^[a-zA-Z0-9._@-]{3,64}$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

// In-memory signing secret: uses SESSION_SECRET env var when configured,
// otherwise generates an ephemeral 32-byte secret per server process.
const SESSION_SIGNING_KEY: Buffer = (() => {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash("sha256").update(envSecret).digest();
  }
  return crypto.randomBytes(32);
})();

// Revoked session token IDs (cleared on process restart since ephemeral signing key also rotates)
const revokedJtis = new Map<string, number>();

// Per-IP auth rate limiter (10 failed attempts per 15-minute window)
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const MAX_AUTH_FAILURES = 10;
const authFailures = new Map<string, { count: number; resetAt: number }>();

function getDataDir(): string {
  const configured = process.env.DATA_DIR?.trim();
  return configured ? path.resolve(configured) : path.resolve(process.cwd(), "data");
}

function getConfigPath(): string {
  return path.join(getDataDir(), "studio-config.json");
}

function getMasterKeyPath(): string {
  return path.join(getDataDir(), ".master.key");
}

function ensureDataDir(): void {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

function getEncryptionKey(): Buffer {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash("sha256").update(`studio-enc:${envSecret}`).digest();
  }
  ensureDataDir();
  const keyPath = getMasterKeyPath();
  if (fs.existsSync(keyPath)) {
    const raw = fs.readFileSync(keyPath, "utf-8").trim();
    if (/^[0-9a-f]{64}$/i.test(raw)) {
      return Buffer.from(raw, "hex");
    }
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyPath, key.toString("hex"), { encoding: "utf-8", mode: 0o600 });
  return key;
}

function encryptText(plaintext: string): EncryptedSecret {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: encrypted.toString("base64"),
  };
}

function decryptText(enc: EncryptedSecret): string | null {
  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(enc.iv, "base64");
    const tag = Buffer.from(enc.tag, "base64");
    const data = Buffer.from(enc.data, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

function readConfig(): StudioConfigFile {
  const configPath = getConfigPath();
  if (!fs.existsSync(configPath)) {
    return { version: 1, tokenVersion: 1 };
  }
  try {
    const raw = fs.readFileSync(configPath, "utf-8");
    const parsed = JSON.parse(raw) as Partial<StudioConfigFile>;
    return {
      version: 1,
      tokenVersion: typeof parsed.tokenVersion === "number" && parsed.tokenVersion >= 1 ? parsed.tokenVersion : 1,
      admin: parsed.admin,
      geminiKeyEnc: parsed.geminiKeyEnc,
    };
  } catch {
    return { version: 1, tokenVersion: 1 };
  }
}

function writeConfig(config: StudioConfigFile): void {
  ensureDataDir();
  const configPath = getConfigPath();
  const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2), { encoding: "utf-8", mode: 0o600 });
  fs.renameSync(tmpPath, configPath);
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, saltHex, 64).toString("hex");
}

function safeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function isEnvAdminConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
}

export function getEnvAdminUsername(): string {
  const raw = process.env.ADMIN_USER?.trim();
  return raw && raw.length > 0 ? raw : "admin";
}

export function needsInitialSetup(): boolean {
  if (isEnvAdminConfigured()) return false;
  const config = readConfig();
  return !config.admin;
}

export function validateUsername(username: unknown): string | null {
  if (typeof username !== "string") return null;
  const trimmed = username.trim();
  if (!USERNAME_RE.test(trimmed)) return null;
  return trimmed;
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string") return null;
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) return null;
  return password;
}

export function setupInitialAdmin(usernameInput: unknown, passwordInput: unknown): {
  ok: true;
  username: string;
  token: string;
} | {
  ok: false;
  status: number;
  error: string;
} {
  if (!needsInitialSetup()) {
    return { ok: false, status: 403, error: "Admin account is already configured." };
  }
  const username = validateUsername(usernameInput);
  if (!username) {
    return {
      ok: false,
      status: 400,
      error: "Username must be 3–64 characters (letters, numbers, ., _, @, -).",
    };
  }
  const password = validatePassword(passwordInput);
  if (!password) {
    return {
      ok: false,
      status: 400,
      error: `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`,
    };
  }

  const config = readConfig();
  if (config.admin || isEnvAdminConfigured()) {
    return { ok: false, status: 403, error: "Admin account is already configured." };
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const passwordHash = hashPassword(password, salt);
  const now = new Date().toISOString();

  config.admin = {
    username,
    salt,
    passwordHash,
    createdAt: now,
    updatedAt: now,
  };
  config.tokenVersion = (config.tokenVersion || 1) + 1;
  writeConfig(config);

  const token = issueSessionToken(username, config.tokenVersion);
  return { ok: true, username, token };
}

export function verifyCredentials(usernameInput: unknown, passwordInput: unknown): {
  valid: boolean;
  username?: string;
} {
  if (typeof usernameInput !== "string" || typeof passwordInput !== "string") {
    return { valid: false };
  }
  const username = usernameInput.trim();
  const password = passwordInput;
  if (!username || !password) return { valid: false };

  // Environment-configured credentials always take precedence when set
  if (isEnvAdminConfigured()) {
    const expectedUser = getEnvAdminUsername();
    const expectedPass = process.env.ADMIN_PASSWORD!.trim();
    const userMatch = safeEqualStrings(username.toLowerCase(), expectedUser.toLowerCase());
    const passMatch = safeEqualStrings(password, expectedPass);
    return userMatch && passMatch ? { valid: true, username: expectedUser } : { valid: false };
  }

  const config = readConfig();
  if (!config.admin) return { valid: false };

  const userMatch = safeEqualStrings(username.toLowerCase(), config.admin.username.toLowerCase());
  const derivedHex = hashPassword(password, config.admin.salt);
  const storedBuf = Buffer.from(config.admin.passwordHash, "hex");
  const derivedBuf = Buffer.from(derivedHex, "hex");
  const passMatch = storedBuf.length === derivedBuf.length && crypto.timingSafeEqual(storedBuf, derivedBuf);

  return userMatch && passMatch ? { valid: true, username: config.admin.username } : { valid: false };
}

export function changeAdminPassword(
  currentPasswordInput: unknown,
  newPasswordInput: unknown,
  activeUsername: string
): { ok: true; token: string } | { ok: false; status: number; error: string } {
  if (isEnvAdminConfigured()) {
    return {
      ok: false,
      status: 400,
      error: "Credentials are managed via ADMIN_USER / ADMIN_PASSWORD environment variables.",
    };
  }
  if (typeof currentPasswordInput !== "string" || !currentPasswordInput) {
    return { ok: false, status: 400, error: "Current password is required." };
  }
  const newPassword = validatePassword(newPasswordInput);
  if (!newPassword) {
    return {
      ok: false,
      status: 400,
      error: `New password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`,
    };
  }

  const check = verifyCredentials(activeUsername, currentPasswordInput);
  if (!check.valid) {
    return { ok: false, status: 401, error: "Current password is incorrect." };
  }

  const config = readConfig();
  if (!config.admin) {
    return { ok: false, status: 400, error: "No local admin account found." };
  }

  const salt = crypto.randomBytes(16).toString("hex");
  config.admin.salt = salt;
  config.admin.passwordHash = hashPassword(newPassword, salt);
  config.admin.updatedAt = new Date().toISOString();
  config.tokenVersion = (config.tokenVersion || 1) + 1;
  writeConfig(config);

  const token = issueSessionToken(config.admin.username, config.tokenVersion);
  return { ok: true, token };
}

interface SessionPayload {
  sub: string;
  jti: string;
  ver: number;
  iat: number;
  exp: number;
}

export function issueSessionToken(username: string, versionOverride?: number): string {
  const config = readConfig();
  const ver = versionOverride ?? config.tokenVersion ?? 1;
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: username,
    jti: crypto.randomBytes(16).toString("hex"),
    ver,
    iat: nowSec,
    exp: nowSec + TOKEN_TTL_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sigB64 = crypto
    .createHmac("sha256", SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

function pruneRevokedJtis(): void {
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [jti, exp] of revokedJtis.entries()) {
    if (exp <= nowSec) revokedJtis.delete(jti);
  }
}

export function verifySessionToken(token: string | undefined | null): {
  valid: boolean;
  username?: string;
  jti?: string;
  exp?: number;
} {
  if (!token || typeof token !== "string") return { valid: false };
  const parts = token.trim().split(".");
  if (parts.length !== 2) return { valid: false };
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return { valid: false };

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest();

  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, "base64url");
  } catch {
    return { valid: false };
  }

  if (providedSig.length !== expectedSig.length || !crypto.timingSafeEqual(providedSig, expectedSig)) {
    return { valid: false };
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf-8")) as SessionPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.jti || typeof payload.exp !== "number" || payload.exp <= nowSec) {
      return { valid: false };
    }
    if (revokedJtis.has(payload.jti)) {
      return { valid: false };
    }
    const config = readConfig();
    if (payload.ver !== (config.tokenVersion ?? 1)) {
      return { valid: false };
    }
    return { valid: true, username: payload.sub, jti: payload.jti, exp: payload.exp };
  } catch {
    return { valid: false };
  }
}

export function revokeSessionToken(token: string | undefined | null): void {
  const verified = verifySessionToken(token);
  if (verified.valid && verified.jti && verified.exp) {
    pruneRevokedJtis();
    revokedJtis.set(verified.jti, verified.exp);
  }
}

export function extractBearerToken(authHeader: unknown): string | null {
  if (typeof authHeader !== "string") return null;
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function checkAuthRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = authFailures.get(ip);
  if (!entry || entry.resetAt <= now) {
    if (entry) authFailures.delete(ip);
    return { allowed: true };
  }
  if (entry.count >= MAX_AUTH_FAILURES) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordAuthFailure(ip: string): void {
  const now = Date.now();
  const entry = authFailures.get(ip);
  if (!entry || entry.resetAt <= now) {
    authFailures.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearAuthFailures(ip: string): void {
  authFailures.delete(ip);
}

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 10) return "••••••••";
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

function getSavedGeminiApiKey(): string {
  const config = readConfig();
  if (!config.geminiKeyEnc) return "";
  const decrypted = decryptText(config.geminiKeyEnc);
  return decrypted ? decrypted.trim() : "";
}

function getEnvGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.API_KEY || "").trim();
}

export function getEffectiveGeminiApiKey(): string {
  const saved = getSavedGeminiApiKey();
  if (saved) return saved;
  return getEnvGeminiApiKey();
}

export function getGeminiKeyStatus(): GeminiKeyStatus {
  const saved = getSavedGeminiApiKey();
  const envKey = getEnvGeminiApiKey();

  if (saved) {
    return {
      configured: true,
      source: "saved",
      maskedKey: maskApiKey(saved),
      envConfigured: Boolean(envKey),
      hasSavedKey: true,
    };
  }
  if (envKey) {
    return {
      configured: true,
      source: "env",
      maskedKey: maskApiKey(envKey),
      envConfigured: true,
      hasSavedKey: false,
    };
  }
  return {
    configured: false,
    source: "none",
    maskedKey: null,
    envConfigured: false,
    hasSavedKey: false,
  };
}

export function setSavedGeminiApiKey(rawKey: unknown): {
  ok: true;
  status: GeminiKeyStatus;
} | {
  ok: false;
  error: string;
} {
  if (typeof rawKey !== "string") {
    return { ok: false, error: "Gemini API key must be a string." };
  }
  const trimmed = rawKey.trim();
  if (trimmed.length < 10 || trimmed.length > 512 || /\s/.test(trimmed)) {
    return { ok: false, error: "Please enter a valid Gemini API key without spaces." };
  }

  const config = readConfig();
  config.geminiKeyEnc = encryptText(trimmed);
  writeConfig(config);
  return { ok: true, status: getGeminiKeyStatus() };
}

export function clearSavedGeminiApiKey(): GeminiKeyStatus {
  const config = readConfig();
  delete config.geminiKeyEnc;
  writeConfig(config);
  return getGeminiKeyStatus();
}
