import React, { useState } from 'react';
import { Radio, Lock, User, Key, Eye, EyeOff, Loader2, AlertCircle, ShieldCheck } from 'lucide-react';
import { ThemeSwitcher } from './ThemeSwitcher';
import { ThemeId } from '../themes';

export interface StudioGeminiStatus {
  configured: boolean;
  source: 'saved' | 'env' | 'none';
  maskedKey: string | null;
  envConfigured: boolean;
  hasSavedKey: boolean;
}

interface AuthGateProps {
  needsSetup: boolean;
  themeId: ThemeId;
  onThemeChange: (id: ThemeId) => void;
  onAuthenticated: (payload: {
    token: string;
    username: string;
    envManaged: boolean;
    gemini?: StudioGeminiStatus;
  }) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  needsSetup,
  themeId,
  onThemeChange,
  onAuthenticated,
}) => {
  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [initialApiKey, setInitialApiKey] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedUser = username.trim();
    if (!trimmedUser) {
      setError('Please enter a username.');
      return;
    }
    if (!password) {
      setError('Please enter a password.');
      return;
    }
    if (needsSetup) {
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const body = needsSetup
        ? {
            username: trimmedUser,
            password,
            ...(initialApiKey.trim() ? { geminiApiKey: initialApiKey.trim() } : {}),
          }
        : { username: trimmedUser, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Authentication failed. Please try again.');
        return;
      }
      if (!data?.token || !data?.username) {
        setError('Unexpected response from server.');
        return;
      }
      onAuthenticated({
        token: data.token,
        username: data.username,
        envManaged: Boolean(data.envManaged),
        gemini: data.gemini,
      });
    } catch (err: any) {
      setError(err?.message || 'Unable to reach the studio server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 w-full h-full bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-y-auto font-sans flex flex-col">
      {/* Subtle top bar with brand & theme switcher */}
      <header className="w-full max-w-4xl mx-auto px-6 py-5 flex items-center justify-between">
        <div className="flex items-center gap-2.5 text-base font-extrabold tracking-tight text-[var(--text-primary)]">
          <Radio className="w-5 h-5 text-[var(--accent-primary)] shrink-0" />
          <span>hAI.RadioShow</span>
        </div>
        <ThemeSwitcher themeId={themeId} onChange={onThemeChange} />
      </header>

      <main className="flex-1 flex items-center justify-center px-6 pb-12">
        <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-3xl p-7 md:p-8 shadow-2xl backdrop-blur-xl space-y-6">
          <div className="space-y-2">
            <div className="w-11 h-11 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--accent-primary)] mb-3">
              {needsSetup ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
              {needsSetup ? 'Admin Setup' : 'Studio Sign In'}
            </h1>
            <p className="text-xs md:text-sm text-[var(--text-muted)] leading-relaxed">
              {needsSetup
                ? 'Create your local administrator account to protect access to hAI.RadioShow on your network.'
                : 'Sign in with your studio credentials to access hAI.RadioShow.'}
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-2.5 text-xs text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Username
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-[var(--text-dim)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  autoFocus
                  placeholder="admin"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-sm text-[var(--text-primary)] placeholder:text-[var(--text-dim)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[var(--text-dim)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  placeholder={needsSetup ? 'Minimum 8 characters' : 'Enter password'}
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-sm text-[var(--text-primary)] placeholder:text-[var(--text-dim)]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {needsSetup && (
              <>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[var(--text-dim)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder="Repeat password"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-sm text-[var(--text-primary)] placeholder:text-[var(--text-dim)]"
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    Gemini API Key <span className="text-[var(--text-dim)] font-normal">(optional, can be set later in Settings)</span>
                  </label>
                  <div className="relative">
                    <Key className="w-4 h-4 text-[var(--text-dim)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      value={initialApiKey}
                      onChange={(e) => setInitialApiKey(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="AIza..."
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-sm font-mono text-[var(--text-primary)] placeholder:text-[var(--text-dim)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-50 font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-md mt-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{needsSetup ? 'Creating Account...' : 'Signing In...'}</span>
                </>
              ) : (
                <span>{needsSetup ? 'Create Admin & Enter Studio' : 'Sign In'}</span>
              )}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};
