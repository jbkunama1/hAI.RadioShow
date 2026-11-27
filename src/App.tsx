import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Play, Pause, Volume2, Info, List, ChevronDown, ChevronUp, Sparkles, Settings2, Clock, Radio,
  TerminalSquare, CheckCircle2, Loader2, Bot, Download, Lock, Key, ShieldAlert, Check,
  HelpCircle, User, AlertCircle, RefreshCw, Trash2, ChevronLeft, Share2, Copy, ExternalLink, Globe, LogOut
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut, Auth, User as FirebaseUser } from 'firebase/auth';
import { DEFAULT_COVER_IMAGE, MOCK_SHOW, transformShow } from './data';
import { Transcript } from './components/Transcript';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { AuthGate, StudioGeminiStatus } from './components/AuthGate';
import { SettingsModal } from './components/SettingsModal';
import { ThemeId, getInitialThemeId, persistThemeId, getThemeById } from './themes';
import { saveUserShow, getUserShows, deleteUserShow } from './lib/clientDb';
import DOMPurify from 'dompurify';

const CLIENT_ID_STORAGE_KEY = 'ai_radio_client_id_v1';
let memoryClientId: string | null = null;

function getClientId(): string {
  if (memoryClientId) return memoryClientId;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const existing = window.sessionStorage.getItem(CLIENT_ID_STORAGE_KEY);
      if (existing && /^[a-zA-Z0-9_-]{8,128}$/.test(existing)) {
        memoryClientId = existing;
        return existing;
      }
      const generated =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `cid-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
      window.sessionStorage.setItem(CLIENT_ID_STORAGE_KEY, generated);
      memoryClientId = generated;
      return generated;
    }
  } catch {
    // Ignore storage access errors in sandboxed iframes
  }
  memoryClientId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `cid-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
  return memoryClientId;
}

async function ensurePngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  if (typeof document === 'undefined') return blob;
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to decode cover image for PNG conversion'));
      image.src = objectUrl;
    });
    const width = img.naturalWidth > 0 ? img.naturalWidth : 1024;
    const height = img.naturalHeight > 0 ? img.naturalHeight : 1024;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;
    ctx.drawImage(img, 0, 0, width, height);
    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    return pngBlob || blob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}


const env = ((import.meta as any).env || {}) as Record<string, string | boolean | undefined>;
const IS_DEV = !!env.DEV;
const firebaseConfig =
  typeof env.VITE_FIREBASE_API_KEY === 'string' &&
  env.VITE_FIREBASE_API_KEY.trim() !== '' &&
  typeof env.VITE_FIREBASE_PROJECT_ID === 'string' &&
  env.VITE_FIREBASE_PROJECT_ID.trim() !== ''
    ? {
        apiKey: env.VITE_FIREBASE_API_KEY.trim(),
        authDomain: typeof env.VITE_FIREBASE_AUTH_DOMAIN === 'string' ? env.VITE_FIREBASE_AUTH_DOMAIN.trim() : undefined,
        projectId: env.VITE_FIREBASE_PROJECT_ID.trim(),
        appId: typeof env.VITE_FIREBASE_APP_ID === 'string' ? env.VITE_FIREBASE_APP_ID.trim() : undefined,
      }
    : null;
const auth: Auth | null = firebaseConfig ? getAuth(initializeApp(firebaseConfig)) : null;
// Dynamically generate the direct published/deployed link for sharing,
// completely bypassing the AI Studio editor/builder frame to ensure immediate end-user playback for colleagues
const getPublishedShareLink = (shareId: string) => {
  let origin = window.location.origin;

  // Dynamically map any AI Studio development box subdomain to the corresponding preprod/published/deployed subdomain
  if (origin.includes('ais-dev-')) {
    origin = origin.replace('ais-dev-', 'ais-pre-');
  }

  return `${origin}/?share_id=${shareId}`;
};

// Safe retrieval of query parameters supporting both inline (localhost) and nested iframe scenarios
const getQueryParam = (name: string): string | null => {
  if (typeof window === 'undefined') return null;

  // 1. Try parent referrer URL first (most common when running inside a dynamic AI Studio iframe)
  if (document.referrer) {
    try {
      const referrerUrl = new URL(document.referrer);
      const val = referrerUrl.searchParams.get(name);
      if (val) return val;
    } catch (e) {
      console.error('Failed to parse document.referrer search params', e);
    }
  }

  // 2. Fallback to direct frame's URL
  try {
    const params = new URLSearchParams(window.location.search);
    const val = params.get(name);
    if (val) return val;
  } catch (e) {
    // ignore
  }

  return null;
};

// Dynamically extract the Applet ID from current window URL or referrer URL for robust, dynamic forking / cloning
const getAppletId = (): string => {
  const defaultAppId = '35815e49-e032-468d-893e-d0bb54764b77';
  const uuidRegex = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

  // 1. Try the current frame's URL first
  try {
    const ownMatch = window.location.href.match(uuidRegex);
    if (ownMatch) {
      return ownMatch[0];
    }
  } catch (e) {
    // ignore
  }

  // 2. Try the parent referrer URL (typical when running inside an iframe in AI Studio)
  if (typeof document !== 'undefined' && document.referrer) {
    try {
      const referrerUrl = new URL(document.referrer);
      const match = referrerUrl.href.match(uuidRegex);
      if (match) {
        return match[0];
      }
    } catch (e) {
      // ignore
    }
  }

  return defaultAppId;
};

// Dynamically determine the correct AI Studio origin for Remixes without hardcoding internal staging or staging domains
const getAIStudioBuildUrl = (appletId: string): string => {
  let baseDomain = 'https://ai.studio';
  
  if (typeof document !== 'undefined' && document.referrer) {
    try {
      const referrerUrl = new URL(document.referrer);
      const hostname = referrerUrl.hostname;
      // Automatically adapt to the parent host if it's the official AI Studio or any verified Google sandbox/staging origin
      if (
        hostname === 'ai.studio' || 
        hostname === 'aistudio.google.com' || 
        hostname.endsWith('.google.com') || 
        hostname.endsWith('.google')
      ) {
        baseDomain = referrerUrl.origin;
      }
    } catch (e) {
      // ignore
    }
  }

  return `${baseDomain}/build?clone=${appletId}`;
};

const ThemeAmbientBackground = () => (
  <>
    <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
      <div
        className="absolute -top-[20%] -left-[10%] w-[70vw] h-[70vh] rounded-full filter blur-[120px] animate-blob"
        style={{ backgroundColor: 'var(--blob-1)', mixBlendMode: 'var(--blob-blend)' as any }}
      />
      <div
        className="absolute top-[10%] -right-[10%] w-[60vw] h-[60vh] rounded-full filter blur-[120px] animate-blob animation-delay-2000"
        style={{ backgroundColor: 'var(--blob-2)', mixBlendMode: 'var(--blob-blend)' as any }}
      />
      <div
        className="absolute -bottom-[20%] left-[10%] w-[70vw] h-[70vh] rounded-full filter blur-[120px] animate-blob animation-delay-4000"
        style={{ backgroundColor: 'var(--blob-3)', mixBlendMode: 'var(--blob-blend)' as any }}
      />
      <div
        className="absolute -bottom-[10%] -right-[10%] w-[60vw] h-[60vh] rounded-full filter blur-[120px] animate-blob animation-delay-6000"
        style={{ backgroundColor: 'var(--blob-4)', mixBlendMode: 'var(--blob-blend)' as any }}
      />
      <div
        className="absolute top-[30%] left-[30%] w-[50vw] h-[50vh] rounded-full filter blur-[120px] animate-blob animation-delay-3000"
        style={{ backgroundColor: 'var(--blob-5)', mixBlendMode: 'var(--blob-blend)' as any }}
      />
    </div>
    <div
      className="absolute inset-0 backdrop-blur-[60px] z-0 pointer-events-none"
      style={{ backgroundColor: 'var(--bg-scrim)' }}
    />
  </>
);

export default function App() {
  const [themeId, setThemeId] = useState<ThemeId>(() => getInitialThemeId());
  const activeTheme = getThemeById(themeId);

  useEffect(() => {
    document.documentElement.dataset.theme = themeId;
    persistThemeId(themeId);
  }, [themeId]);

  const [view, setView] = useState<'home' | 'player' | 'generating'>('home');
  const [selectedShow, setSelectedShow] = useState(MOCK_SHOW);
  const [library, setLibrary] = useState([MOCK_SHOW]);
  
  // --- SHARING FLOW STATES ---
  const [isSharedPlaybackMode, setIsSharedPlaybackMode] = useState(false);
  const [sharedShowLoading, setSharedShowLoading] = useState(false);
  const [sharedShowError, setSharedShowError] = useState<string | null>(null);
  const [sharingInProgress, setSharingInProgress] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatus, setUploadStatus] = useState('');
  const [sharingError, setSharingError] = useState<string | null>(null);
  const [mobileDisclaimerExpanded, setMobileDisclaimerExpanded] = useState(true);
  const [isSharingEnabled, setIsSharingEnabled] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [activePrompt, setActivePrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [targetDuration, setTargetDuration] = useState('3');
  const [targetMood, setTargetMood] = useState('Informative');
  const [selectedCategory, setSelectedCategory] = useState<'tech' | 'culture' | 'news' | 'science' | 'history' | 'gaming'>('tech');

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolume] = useState(0.8);

  const [generationLogs, setGenerationLogs] = useState<Array<{
    id: string;
    timestamp: string;
    type: 'info' | 'thinking' | 'tool_call' | 'tool_result' | 'text' | 'error';
    content?: string;
    name?: string;
    args?: any;
    result?: string;
  }>>([]);

  const [generationComplete, setGenerationComplete] = useState(false);
  const [currentStage, setCurrentStage] = useState('Initializing...');
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsedTime, setElapsedTime] = useState<number>(0);
  const [hasQuotaError, setHasQuotaError] = useState(false);

  // --- RATE LIMITER & QUOTA STATES ---
  const DAILY_LIMIT = 3;

  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  // --- STUDIO LAN AUTH & SETTINGS STATE (Bearer token kept strictly in JS memory) ---
  const [studioToken, setStudioToken] = useState<string | null>(null);
  const studioTokenRef = useRef<string | null>(null);
  const [studioAuthChecked, setStudioAuthChecked] = useState(false);
  const [studioNeedsSetup, setStudioNeedsSetup] = useState(false);
  const [studioUsername, setStudioUsername] = useState<string>('');
  const [studioEnvManaged, setStudioEnvManaged] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<StudioGeminiStatus | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const setActiveStudioToken = (token: string | null) => {
    studioTokenRef.current = token;
    setStudioToken(token);
  };

  const handleStudioSignOut = async () => {
    const token = studioTokenRef.current;
    setIsSettingsOpen(false);
    setActiveStudioToken(null);
    setStudioUsername('');
    setGeminiStatus(null);
    if (token) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // ignore network errors on sign-out
      }
    }
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = await res.json();
        setStudioNeedsSetup(Boolean(data.needsSetup));
        setStudioEnvManaged(Boolean(data.envManaged));
      }
    } catch {
      // ignore
    }
  };

  const studioAuthFetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers || {});
    headers.set('x-client-id', getClientId());
    if (studioTokenRef.current) {
      headers.set('Authorization', `Bearer ${studioTokenRef.current}`);
    }
    const res = await fetch(input, { ...init, headers });
    if (res.status === 401 && studioTokenRef.current) {
      setActiveStudioToken(null);
      setIsSettingsOpen(false);
    }
    return res;
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/status');
        if (res.ok && !cancelled) {
          const data = await res.json();
          setStudioNeedsSetup(Boolean(data.needsSetup));
          setStudioEnvManaged(Boolean(data.envManaged));
        }
      } catch (err) {
        console.error('Failed to check studio auth status:', err);
      } finally {
        if (!cancelled) setStudioAuthChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshStudioSettings = async () => {
    if (!studioTokenRef.current) return;
    try {
      const res = await studioAuthFetch('/api/settings');
      if (!res.ok) return;
      const data = await res.json();
      if (data?.username) setStudioUsername(data.username);
      setStudioEnvManaged(Boolean(data?.envManaged));
      if (data?.gemini) setGeminiStatus(data.gemini);
    } catch (err) {
      console.error('Failed to load studio settings:', err);
    }
  };

  const [quota, setQuota] = useState<{
    allowed: boolean;
    limit: number;
    remaining: number;
    used: number;
    unlimited: boolean;
    authRequired: boolean;
  } | null>(null);

  const requiresAuth = !IS_DEV && !!auth && (quota ? quota.authRequired : false);
  const isQuotaExhausted = !IS_DEV && !!quota && !quota.unlimited && quota.remaining <= 0;

  useEffect(() => {
    if (!auth) {
      setCurrentUser(null);
      setAuthLoading(false);
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const handleSignIn = async () => {
    if (!auth) return;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({
      prompt: 'select_account'
    });
    try {
      await signInWithPopup(auth, provider);
    } catch (err) {
      console.error("Error signing in with Google:", err);
    }
  };

  const handleSignOut = async () => {
    if (!auth) return;
    try {
      await signOut(auth);
    } catch (err) {
      console.error("Error signing out:", err);
    }
  };

  const refreshQuota = async () => {
    if (!studioTokenRef.current) return;
    try {
      const res = await studioAuthFetch("/api/quota");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const used = typeof data.used === 'number' ? data.used : 0;
      const limit = typeof data.limit === 'number' ? data.limit : 3;
      const unlimited = Boolean(data.unlimited);
      const authRequired = typeof data.authRequired === 'boolean' ? data.authRequired : false;
      setQuota({
        allowed: unlimited || used < limit,
        limit: limit,
        remaining: unlimited ? 999999 : Math.max(0, limit - used),
        used,
        unlimited,
        authRequired
      });
    } catch (err) {
      console.error("Error loading secure session quota:", err);
      setQuota({
        allowed: true,
        limit: DAILY_LIMIT,
        remaining: DAILY_LIMIT,
        used: 0,
        unlimited: true,
        authRequired: false
      });
    }
  };

  useEffect(() => {
    if (!studioToken) return;
    refreshQuota();
    refreshStudioSettings();
  }, [currentUser, studioToken]);

  useEffect(() => {
    let interval: any;
    if (isGenerating && startTime) {
      interval = setInterval(() => {
        setElapsedTime(Date.now() - startTime);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isGenerating, startTime]);

  const formatElapsed = (ms: number) => {
    const totalSeconds = Math.floor(ms / 1000);
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    if (mins > 0) return `${mins}m ${secs}s`;
    return `${secs}s`;
  };

  const scrubText = (text: string) => {
    if (!text) return text;
    // Scrub GEMINI_API_KEY=... and "GEMINI_API_KEY": "..." and raw API keys
    return text
      .replace(/(GEMINI_API_KEY\s*(?:=|:)\s*)[^\s"'\\]+/g, '$1***')
      .replace(/("GEMINI_API_KEY"\s*:\s*")[^"]+"/g, '$1***"')
      .replace(/AIza[a-zA-Z0-9_-]{35}/g, '***')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  };

  const renderMarkdown = (text: string) => {
    let html = String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/```([\s\S]*?)```/g, '<pre class="bg-[var(--bg-code)] p-3 rounded-lg text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap font-mono text-[10px] border border-[var(--border-subtle)] my-2">$1</pre>')
      .replace(/`([^`]+)`/g, '<code class="bg-[var(--bg-subtle)] px-1 py-0.5 rounded text-[var(--accent-primary)] font-mono text-[10px]">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/\n/g, '<br/>');
    return <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html, { FORBID_TAGS: ['style'] }) }} />;
  };

  const humanizeToolName = (name: string) => {
    const map: Record<string, string> = {
      'read_file': 'Read file',
      'list_files': 'List files',
      'bash': 'Run command',
      'google_search': 'Google search',
      'code_execution_call': 'Run command',
    };
    return map[name] || name;
  };

  const formatToolResult = (name: string | undefined, rawResult: string | undefined) => {
    if (!rawResult) return null;

    const unwrap = (str: any): any => {
      let current = str;
      for (let i = 0; i < 5; i++) {
        if (typeof current === 'string') {
          const trimmed = current.trim();
          if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('"')) {
            try {
              current = JSON.parse(trimmed);
            } catch (e) {
              // If it fails to parse but starts and ends with quotes, try stripping them and unescaping
              if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
                try {
                  const unescaped = trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
                  current = JSON.parse(unescaped);
                } catch (e2) {
                  break;
                }
              } else {
                break;
              }
            }
          } else {
            break;
          }
        } else {
          break;
        }
      }
      return current;
    };

    let data = unwrap(rawResult);
    if (data && typeof data === 'object' && 'result' in data) {
      const inner = unwrap(data.result);
      if (inner && typeof inner === 'object') {
        data = inner;
      } else if (typeof inner === 'string') {
        data = inner;
      }
    }

    if (name === 'list_files' && data && Array.isArray(data.files)) {
      return (
        <div className="bg-[var(--bg-code)] p-3 rounded-lg border border-[var(--border-subtle)]">
          <div className="flex flex-col gap-1 py-1">
            {data.files.map((f: string, i: number) => (
              <div key={i} className="flex items-center gap-2 text-[var(--text-secondary)] font-mono text-[10px]">
                <div className="w-1 h-1 rounded-full bg-[var(--text-dim)]" />
                <span>{f}</span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    let textToShow = '';
    if (name === 'read_file' && data && typeof data.content === 'string') {
      textToShow = data.content;
    } else if (name === 'read_file' && data && typeof data.error === 'string') {
      textToShow = data.error;
    } else if (name === 'bash' && data) {
      if (typeof data.output === 'string') {
        textToShow = data.output;
      } else if (typeof data.error === 'string') {
        textToShow = data.error;
      } else if (typeof data === 'object') {
        textToShow = JSON.stringify(data, null, 2);
      } else {
        textToShow = String(data);
      }
    } else if (typeof data === 'object') {
      textToShow = JSON.stringify(data, null, 2);
    } else {
      textToShow = String(data);
    }

    textToShow = textToShow.replace(/\\n/g, '\n').replace(/\\"/g, '"');

    return (
      <pre className="bg-[var(--bg-code)] p-3 rounded-lg text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap font-mono text-[10px] border border-[var(--border-subtle)]">
        {scrubText(textToShow)}
      </pre>
    );
  };

  const downloadLogs = () => {
    const logText = generationLogs.map(l => {
      let content = l.content || '';
      if (l.type === 'tool_call') content = `${l.name}(${JSON.stringify(l.args)})`;
      if (l.type === 'tool_result') content = `${l.name || 'result'}: ${l.result}`;
      return `[${l.timestamp}] [${l.type}] ${scrubText(content)}`;
    }).join('\\n');

    const blob = new Blob([logText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agent-logs-${new Date().toISOString().replace(/:/g, '-')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const audioRef = useRef<HTMLAudioElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const generationIdRef = useRef<string | null>(null);
  const progress = currentTime / (selectedShow.duration || 1);

  // --- TTS LOCAL FALLBACK PLAYBACK ENGINE REFS & LOGIC ---
  const ttsIntervalRef = useRef<any>(null);
  const ttsCurrentSpeakerIndexRef = useRef<number>(-1);
  const isTtsPlayMode = !selectedShow.audioUrl;

  const getSegmentIndexAtTime = (time: number) => {
    return selectedShow.transcript?.findIndex(
      line => time >= line.start && time < line.end
    ) ?? -1;
  };

  const speakCurrentSegment = (time: number) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    const currentIndex = getSegmentIndexAtTime(time);
    ttsCurrentSpeakerIndexRef.current = currentIndex;
    if (currentIndex !== -1) {
      const segment = selectedShow.transcript[currentIndex];
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(segment.text);
      const voices = window.speechSynthesis.getVoices();
      
      const isSpeakerA = segment.speaker?.toLowerCase().includes('host') || 
                         segment.speaker?.toLowerCase().includes('alice') || 
                         segment.speaker?.toLowerCase().includes('one') || 
                         currentIndex % 2 === 0;
                         
      if (voices.length > 0) {
        if (isSpeakerA) {
          const femaleVoice = voices.find(v => v.name.toLowerCase().includes('female') || 
                                              v.name.toLowerCase().includes('zira') || 
                                              v.name.toLowerCase().includes('google us english') ||
                                              v.lang.startsWith('en'));
          if (femaleVoice) utterance.voice = femaleVoice;
        } else {
          const maleVoice = voices.find(v => v.name.toLowerCase().includes('male') || 
                                            v.name.toLowerCase().includes('david') || 
                                            v.name.toLowerCase().includes('google us') ||
                                            v.lang.startsWith('en'));
          if (maleVoice) utterance.voice = maleVoice;
        }
      }
      utterance.rate = 1.05;
      window.speechSynthesis.speak(utterance);
    }
  };

  const checkAndSpeakForTime = (time: number) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    const currentIndex = getSegmentIndexAtTime(time);
    if (currentIndex !== -1 && currentIndex !== ttsCurrentSpeakerIndexRef.current) {
      ttsCurrentSpeakerIndexRef.current = currentIndex;
      const segment = selectedShow.transcript[currentIndex];
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(segment.text);
      const voices = window.speechSynthesis.getVoices();
      
      const isSpeakerA = segment.speaker?.toLowerCase().includes('host') || 
                         segment.speaker?.toLowerCase().includes('alice') || 
                         segment.speaker?.toLowerCase().includes('one') || 
                         currentIndex % 2 === 0;
                         
      if (voices.length > 0) {
        if (isSpeakerA) {
          const femaleVoice = voices.find(v => v.name.toLowerCase().includes('female') || 
                                              v.name.toLowerCase().includes('zira') || 
                                              v.name.toLowerCase().includes('google us english') ||
                                              v.lang.startsWith('en'));
          if (femaleVoice) utterance.voice = femaleVoice;
        } else {
          const maleVoice = voices.find(v => v.name.toLowerCase().includes('male') || 
                                            v.name.toLowerCase().includes('david') || 
                                            v.name.toLowerCase().includes('google us') ||
                                            v.lang.startsWith('en'));
          if (maleVoice) utterance.voice = maleVoice;
        }
      }
      utterance.rate = 1.05;
      window.speechSynthesis.speak(utterance);
    }
  };

  useEffect(() => {
    return () => {
      if (ttsIntervalRef.current) clearInterval(ttsIntervalRef.current);
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // When selectedShow changes, reset currentTime and pause playback
  useEffect(() => {
    setCurrentTime(0);
    setIsPlaying(false);
    if (ttsIntervalRef.current) clearInterval(ttsIntervalRef.current);
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, [selectedShow]);


  useEffect(() => {
    if (!studioToken) return;

    // Check sharing configuration
    studioAuthFetch('/api/share/config')
      .then(res => res.json())
      .then(data => {
        setIsSharingEnabled(!!data.isSharingEnabled);
      })
      .catch(err => {
        console.error("Error fetching sharing config:", err);
        setIsSharingEnabled(false);
      });

    const loadData = async () => {
      let userShows: any[] = [];
      try {
        userShows = await getUserShows();
      } catch (e) {
        console.error("Failed to load user-generated shows from IndexedDB:", e);
      }

      const isShared = getQueryParam('share_id') || getQueryParam('share');

      studioAuthFetch('/api/shows')
        .then(res => res.json())
        .then((shows: any[]) => {
          const transformedShows = (shows && shows.length > 0)
            ? shows.map(show => transformShow({
                ...show,
                coverImage: show.coverImage || "https://www.gstatic.com/aistudio/starter-apps/assets/ai_radio/cover.jpg"
              }))
            : [];

          // Merge: user shows + fetched public shows + baseline pre-generated show
          const merged = [...userShows, ...transformedShows, MOCK_SHOW];
          const uniqueShows = merged.filter((show, index, self) =>
            index === self.findIndex((s) => s.title === show.title)
          );

          setLibrary(uniqueShows);
          if (!isShared && uniqueShows.length > 0) {
            setSelectedShow(uniqueShows[0]);
          }
        })
        .catch(err => {
          console.error("Error loading public shows, using local fallback shows:", err);
          const merged = [...userShows, MOCK_SHOW];
          const uniqueShows = merged.filter((show, index, self) =>
            index === self.findIndex((s) => s.title === show.title)
          );
          setLibrary(uniqueShows);
          if (!isShared && uniqueShows.length > 0) {
            setSelectedShow(uniqueShows[0]);
          }
        });
    };

    loadData();
  }, [studioToken]);

  // --- PLAYBACK OF SHARED SHOW ON BOOT ---
  useEffect(() => {
    if (!studioToken) return;
    const shareId = getQueryParam('share_id') || getQueryParam('share');

    if (shareId) {
      console.log(`[Sharing] Found shareId: ${shareId}`);
      setIsSharedPlaybackMode(true);
      setSharedShowLoading(true);
      setView('player');

      studioAuthFetch(`/api/shares/${shareId}`)
        .then(res => {
          if (!res.ok) throw new Error('Shared show not found on server');
          return res.json();
        })
        .then(data => {
          if (data && data.title) {
            setSelectedShow({
              ...data,
              coverImage: data.coverImage || DEFAULT_COVER_IMAGE,
            });
          } else {
            throw new Error('Invalid shared show data received');
          }
          setSharedShowLoading(false);
        })
        .catch(err => {
          console.error("Failed to load shared show:", err);
          setSharedShowError(err.message || "Failed to load the shared show");
          setSharedShowLoading(false);
        });
    }
  }, [studioToken]);

  const getBlobFromUrl = async (url: string): Promise<Blob> => {
    if (url.startsWith('data:')) {
      const res = await fetch(url);
      return await res.blob();
    }
    const isExternal = url.startsWith('http') && !url.startsWith(window.location.origin);
    const fetchUrl = isExternal
      ? `/api/download-proxy?url=${encodeURIComponent(url)}`
      : url;
    const res = await studioAuthFetch(fetchUrl);
    if (!res.ok) throw new Error(`Failed to fetch media file: ${res.statusText}`);
    return await res.blob();
  };

  const handleShare = async () => {
    if (!selectedShow) return;

    // Check if we already have a generated share ID/URL for this specific show to prevent duplicate uploads
    if (selectedShow.shareId) {
      const existingShareUrl = selectedShow.shareUrl || getPublishedShareLink(selectedShow.shareId);
      setIsShareModalOpen(true);
      setSharingInProgress(false);
      setUploadProgress(100);
      setUploadStatus('Retrieving existing shared radio show link...');
      setShareUrl(existingShareUrl);
      return;
    }

    setSharingInProgress(true);
    setIsShareModalOpen(true);
    setShareUrl(null);
    setSharingError(null);
    setCopySuccess(false);
    setUploadProgress(0);
    setUploadStatus('Preparing metadata...');

    try {
      // 1. Send metadata to server to retrieve signed upload/read URLs
      const metadata = {
        title: selectedShow.title,
        summary: selectedShow.summary || selectedShow.description || "",
        transcript: selectedShow.transcript || [],
        prompt: selectedShow.prompt || prompt || "",
        duration: selectedShow.duration,
        host: selectedShow.host || "",
        isBase64Encoded: selectedShow.isBase64Encoded || false,
        date: selectedShow.date || new Date().toLocaleDateString()
      };

      const res = await studioAuthFetch('/api/share', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(metadata)
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `Server responded with ${res.status}`);
      }

      const data = await res.json();
      if (!data || !data.shareId) {
        throw new Error("Invalid response received from sharing API (make sure GCS is configured on backend)");
      }

      const {
        shareId,
        uploadUrl,
        uploadCoverUrl,
        alreadyExists,
        audioAlreadyUploaded,
        coverAlreadyUploaded,
      } = data;

      if (alreadyExists) {
        // Reuse GCS share URL directly without uploading audio/cover
        setUploadStatus('Retrieving existing shared files from GCS...');
        setUploadProgress(80);
        
        const generatedShareUrl = getPublishedShareLink(shareId);
        const updatedShow = { ...selectedShow, shareId, shareUrl: generatedShareUrl };
        setSelectedShow(updatedShow);
        setLibrary(prev => prev.map(s => s.title === selectedShow.title ? updatedShow : s));

        if (selectedShow.isUserGenerated) {
          try {
            await saveUserShow(updatedShow);
          } catch (e) {
            console.error("Failed to save shared show metadata into IndexedDB:", e);
          }
        }

        setUploadProgress(100);
        setUploadStatus('Retrieved existing share link from GCS!');
        setShareUrl(generatedShareUrl);
        return;
      }

      if (!uploadUrl || !uploadCoverUrl) {
        throw new Error("Missing upload URLs in sharing API response");
      }

      // 2. Load and upload the audio file/blob unless already present on GCS
      if (!audioAlreadyUploaded) {
        setUploadStatus('Fetching radio show audio stream...');
        setUploadProgress(5);
        const audioBlob = await getBlobFromUrl(selectedShow.audioUrl);
        const audioMime = audioBlob.type === 'audio/wav' ? 'audio/wav' : 'audio/mpeg';

        // 3. Upload the audio stream with progress bar
        setUploadStatus('Uploading stereo audio stream to GCS...');
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', uploadUrl, true);
          xhr.setRequestHeader('Content-Type', audioMime);
          xhr.setRequestHeader('x-client-id', getClientId());
          if (studioTokenRef.current) {
            xhr.setRequestHeader('Authorization', `Bearer ${studioTokenRef.current}`);
          }

          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
              // Map audio progress to 10% - 80%
              const percent = Math.round((e.loaded / e.total) * 70) + 10;
              setUploadProgress(percent);
            }
          };

          xhr.onload = () => {
            if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 409) {
              resolve();
            } else {
              reject(new Error(`Audio upload failed with status ${xhr.status}`));
            }
          };

          xhr.onerror = () => reject(new Error('Audio upload failed due to network error'));
          xhr.send(audioBlob);
        });
      }

      // 4. Load and upload the cover image unless already present on GCS
      if (!coverAlreadyUploaded) {
        setUploadStatus('Uploading high-res cover art canvas to GCS...');
        setUploadProgress(82);

        let coverBlob: Blob | null = null;
        const coverSource = selectedShow.coverImage || DEFAULT_COVER_IMAGE;
        if (coverSource) {
          try {
            const rawCoverBlob = await getBlobFromUrl(coverSource);
            coverBlob = await ensurePngBlob(rawCoverBlob);
          } catch (err) {
            console.warn("Could not retrieve cover art canvas blob, falling back to default SVG artwork...", err);
            try {
              const fallbackRaw = await getBlobFromUrl(DEFAULT_COVER_IMAGE);
              coverBlob = await ensurePngBlob(fallbackRaw);
            } catch {
              coverBlob = null;
            }
          }
        }

        if (coverBlob) {
          await new Promise<void>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('PUT', uploadCoverUrl, true);
            xhr.setRequestHeader('Content-Type', 'image/png');
            xhr.setRequestHeader('x-client-id', getClientId());
            if (studioTokenRef.current) {
              xhr.setRequestHeader('Authorization', `Bearer ${studioTokenRef.current}`);
            }

            xhr.upload.onprogress = (e) => {
              if (e.lengthComputable) {
                // Map cover progress to 82% - 98%
                const percent = Math.round((e.loaded / e.total) * 16) + 82;
                setUploadProgress(percent);
              }
            };

            xhr.onload = () => {
              if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 409) {
                resolve();
              } else {
                reject(new Error(`Cover upload failed with status ${xhr.status}`));
              }
            };

            xhr.onerror = () => reject(new Error('Cover upload failed due to network error'));
            xhr.send(coverBlob);
          });
        }
      }

      // 5. Complete and update state
      const generatedShareUrl = getPublishedShareLink(shareId);
      const updatedShow = { ...selectedShow, shareId, shareUrl: generatedShareUrl };
      setSelectedShow(updatedShow);
      setLibrary(prev => prev.map(s => s.title === selectedShow.title ? updatedShow : s));

      if (selectedShow.isUserGenerated) {
        try {
          await saveUserShow(updatedShow);
        } catch (e) {
          console.error("Failed to save shared show metadata into IndexedDB:", e);
        }
      }

      setUploadProgress(100);
      setUploadStatus('Share creation successfully completed!');
      setShareUrl(generatedShareUrl);
    } catch (err: any) {
      console.error("Error creating viral share:", err);
      const errMsg = err.message || "Failed to package or upload files";
      setUploadStatus(`Error: ${errMsg}`);
      setSharingError(errMsg);
      setUploadProgress(0);
    } finally {
      setSharingInProgress(false);
    }
  };

  const copyShareUrl = () => {
    if (shareUrl) {
      navigator.clipboard.writeText(shareUrl)
        .then(() => {
          setCopySuccess(true);
          setTimeout(() => setCopySuccess(false), 2000);
        })
        .catch(err => console.error("Could not copy:", err));
    }
  };

  const exitSharedPlayback = () => {
    setIsSharedPlaybackMode(false);
    setSharedShowError(null);
    window.history.replaceState({}, '', window.location.pathname);
    setView('home');
  };

  const remixSharedShow = () => {
    if (selectedShow && selectedShow.prompt) {
      setPrompt(selectedShow.prompt);
    }
    setIsSharedPlaybackMode(false);
    setSharedShowError(null);
    window.history.replaceState({}, '', window.location.pathname);
    setView('home');
  };

  const togglePlay = () => {
    if (isTtsPlayMode) {
      if (isPlaying) {
        if (ttsIntervalRef.current) clearInterval(ttsIntervalRef.current);
        if (typeof window !== 'undefined' && window.speechSynthesis) {
          window.speechSynthesis.cancel();
        }
        setIsPlaying(false);
      } else {
        setIsPlaying(true);
        let accumulatedTime = currentTime;
        
        speakCurrentSegment(accumulatedTime);

        ttsIntervalRef.current = setInterval(() => {
          accumulatedTime += 0.5; // robust and lightweight 0.5s chunks
          if (accumulatedTime >= selectedShow.duration) {
            accumulatedTime = selectedShow.duration;
            if (ttsIntervalRef.current) clearInterval(ttsIntervalRef.current);
            if (typeof window !== 'undefined' && window.speechSynthesis) {
              window.speechSynthesis.cancel();
            }
            setIsPlaying(false);
          }
          setCurrentTime(accumulatedTime);
          checkAndSpeakForTime(accumulatedTime);
        }, 500);
      }
    } else {
      if (audioRef.current) {
        if (isPlaying) {
          audioRef.current.pause();
        } else {
          audioRef.current.play();
        }
        setIsPlaying(!isPlaying);
      }
    }
  };

  const handleDownload = async (e: React.MouseEvent, show: any) => {
    e.preventDefault();
    e.stopPropagation();

    try {
      const JSZip = (await import('jszip')).default;
      const zip = new JSZip();

      // Helper to fetch/convert any URL or data URI to a Blob
      const getFileContent = async (url: string): Promise<Blob> => {
        if (url.startsWith('data:')) {
          const res = await fetch(url);
          return await res.blob();
        }
        const isExternal = url.startsWith('http') && !url.startsWith(window.location.origin);
        const fetchUrl = isExternal
          ? `/api/download-proxy?url=${encodeURIComponent(url)}`
          : url;
        const res = await studioAuthFetch(fetchUrl);
        if (!res.ok) throw new Error(`Failed to fetch URL: ${url}`);
        return await res.blob();
      };

      // Helper to convert seconds into "MM:SS"
      const formatTimecode = (seconds: number) => {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
      };

      // Add audio file to ZIP in memory
      if (show.audioUrl) {
        try {
          const audioBlob = await getFileContent(show.audioUrl);
          const audioFileName = audioBlob.type.includes("wav") ? "ai_radio.wav" : "ai_radio.mp3";
          zip.file(audioFileName, audioBlob);
        } catch (err) {
          console.error("Failed to include audio in zip:", err);
        }
      }

      // Add cover image to ZIP in memory
      if (show.coverImage) {
        try {
          const rawImgBlob = await getFileContent(show.coverImage);
          const pngBlob = await ensurePngBlob(rawImgBlob);
          zip.file("cover.png", pngBlob);
        } catch (err) {
          console.error("Failed to include cover in zip:", err);
        }
      }

      // Reconstruct show_notes.json format
      const showNotesJson = {
        show_title: show.title,
        show_duration: formatTimecode(show.duration),
        two_sentence_summary: show.summary,
        date_of_generation: show.date,
        timecoded_transcript: show.transcript ? show.transcript.map((line: any) => ({
          timecode: formatTimecode(line.start),
          speaker: line.speaker,
          text: line.text
        })) : []
      };

      zip.file("show_notes.json", JSON.stringify(showNotesJson, null, 2));

      // Generate the zip on the client side
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const blobUrl = window.URL.createObjectURL(zipBlob);
      
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${show.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-show.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      console.error('In-browser ZIP creation failed, falling back to individual download:', err);
      
      const downloadFile = (url: string, defaultName: string) => {
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      };

      if (show.audioUrl) downloadFile(show.audioUrl, 'ai_radio.mp3');
      if (show.coverImage) downloadFile(show.coverImage, 'cover.png');
    }
  };

  const onTimeUpdate = () => {
    if (!isTtsPlayMode && audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const seek = (time: number) => {
    if (isTtsPlayMode) {
      setCurrentTime(time);
      if (isPlaying) {
        speakCurrentSegment(time);
      } else {
        if (typeof window !== 'undefined' && window.speechSynthesis) {
          window.speechSynthesis.cancel();
        }
        ttsCurrentSpeakerIndexRef.current = -1;
      }
    } else {
      if (audioRef.current) {
        audioRef.current.currentTime = time;
        setCurrentTime(time);
        if (!isPlaying) {
          audioRef.current.play();
          setIsPlaying(true);
        }
      }
    }
  };

  const stepTime = (amount: number) => {
    const newTime = Math.max(0, Math.min(selectedShow.duration, currentTime + amount));
    seek(newTime);
  };

  const handleGenerate = async (e?: React.FormEvent, overridePrompt?: string, overrideDuration?: string, overrideMood?: string) => {
    if (e) e.preventDefault();
    if (requiresAuth && !auth?.currentUser) {
      await handleSignIn();
      return;
    }
    const p = overridePrompt ?? prompt;
    const d = overrideDuration ?? targetDuration;
    const m = overrideMood ?? targetMood;
    if (!p.trim()) return;

    if (isQuotaExhausted) {
      return;
    }

    setActivePrompt(p);
    if (overridePrompt) setPrompt(overridePrompt);
    if (overrideDuration) setTargetDuration(overrideDuration);
    if (overrideMood) setTargetMood(overrideMood);

    setIsGenerating(true);
    setView('generating');
    setGenerationLogs([]);
    setHasQuotaError(false);

    setStartTime(Date.now());
    setElapsedTime(0);
    setGenerationComplete(false);
    setCurrentStage('Initializing...');

    let generatedShow: typeof MOCK_SHOW | null = null;

    abortControllerRef.current = new AbortController();
    const generationId = Math.random().toString(36).substring(2, 15);
    generationIdRef.current = generationId;

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      console.log("[Client] Sending POST request to /api/generate-show with payload:", {
        topic: p,
        duration: d,
        mood: m,
        generationId
      });

      const response = await studioAuthFetch('/api/generate-show', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          topic: p,
          duration: d,
          mood: m,
          generationId
        }),
        signal: abortControllerRef.current.signal
      });

      console.log("[Client] Server response received. Status code:", response.status, "Status Text:", response.statusText);

      if (response.status === 429) {
        const errData = await response.json().catch(() => ({}));
        console.warn("[Client] Received 429 too many requests. Payload:", errData);
        setIsGenerating(false);
        setView('home');
        setGenerationLogs(prev => [...prev, {
          id: Math.random().toString(),
          timestamp: new Date().toISOString().split('T')[1].split('.')[0],
          type: 'error',
          content: errData.error || "Generation limit exceeded. Please try again tomorrow."
        }]);
        refreshQuota();
        return;
      }

      if (!response.ok) {
        console.error("[Client] Non-2xx response. Throwing error.");
        throw new Error(`API Error: ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        console.error("[Client] Response is ok but body reader is null.");
        throw new Error("No response body");
      }
      console.log("[Client] ReadableStream reader acquired successfully. Entering chunk consumption loop...");

      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          console.log("[Client] ReadableStream reader reported done=true.");
          break;
        }

        const decodedChunk = decoder.decode(value, { stream: true });
        console.log(`[Client] Chunk received: ${value.length} bytes. Decoded text:`, decodedChunk);
        
        buffer += decodedChunk;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          console.log("[Client] Raw line in buffer:", line);
          if (!line.startsWith("data: ")) continue;
          const dataStr = line.slice(6);
          if (dataStr === "[DONE]") {
            console.log("[Client] Processed [DONE] signal.");
            continue;
          }

          try {
            const event = JSON.parse(dataStr);
            console.info("[Client] Parsed event payload:", event);
            const timestamp = new Date().toISOString().split('T')[1].split('.')[0];

            if (event.type === "info" || event.type === "error") {
               if (event.message?.includes('Downloading')) setCurrentStage('Extracting final files...');
               else if (event.message?.includes('Writing radio broadcast script')) setCurrentStage('Writing script...');
               else if (event.message?.includes('Generating speech')) setCurrentStage('Generating speech...');
               else if (event.message?.includes('Mixing broadcast audio')) setCurrentStage('Mixing audio...');
               else if (event.message?.includes('Generating cover image')) setCurrentStage('Generating cover image...');
               if (event.type === "error" && (
                 event.message?.toLowerCase().includes("quota") || 
                 event.message?.toLowerCase().includes("too_many_requests") || 
                 event.message?.toLowerCase().includes("resource_exhausted") ||
                 event.message?.toLowerCase().includes("limit")
               )) {
                 console.warn("[Client] Event error matches quota limits. Setting hasQuotaError=true.");
                 setHasQuotaError(true);
               }
               setGenerationLogs(prev => [...prev, {
                 id: Math.random().toString(), timestamp, type: event.type, content: event.message
               }]);
            } else if (event.type === "thinking" || event.type === "text") {
               setGenerationLogs(prev => {
                 try {
                   const lastLog = prev[prev.length - 1];
                   const eventText = typeof event.text === 'string' ? event.text : (event.text ? String(event.text) : "");
                   
                   if (lastLog && lastLog.type === event.type) {
                     // Ignore exact duplicates
                     if (eventText === lastLog.content) return prev;

                     const lastContent = typeof lastLog.content === 'string' ? lastLog.content : "";
                     let newContent = lastContent;
                     if (eventText.startsWith(lastContent)) {
                       // API sent the full accumulated text
                       newContent = eventText;
                     } else {
                       // API sent a delta
                       newContent += eventText;
                     }

                     const updated = [...prev];
                     updated[updated.length - 1] = {
                       ...lastLog,
                       content: newContent,
                       timestamp
                     };
                     return updated;
                   }
                   return [...prev, { id: Math.random().toString(), timestamp, type: event.type, content: eventText }];
                 } catch (innerErr) {
                   console.error("[Client] Error inside setGenerationLogs callback:", innerErr);
                   return prev;
                 }
               });
            } else if (event.type === "tool_call") {
               console.log("[Client] Processing tool_call event:", event.name, "with args:", event.arguments);
               if (event.name === 'code_execution_call' || event.name === 'bash') {
                 const cmd = (event.arguments?.command || event.arguments?.code || "") as string;
                 if (cmd.includes('fetch_hn.py') || cmd.includes('fetch_github.py') || cmd.includes('fetch_url.py')) setCurrentStage('Researching topic...');
                 else if (cmd.includes('generate_script.py')) setCurrentStage('Writing script...');
                 else if (cmd.includes('generate_tts.py')) setCurrentStage('Generating speech...');
                 else if (cmd.includes('generate_music.py')) setCurrentStage('Generating music...');
                 else if (cmd.includes('mix_audio.py')) setCurrentStage('Mixing audio...');
                 else if (cmd.includes('generate_metadata.py')) setCurrentStage('Generating metadata...');
                 else if (cmd.includes('generate_image.py')) setCurrentStage('Generating cover image...');
               } else if (event.name === 'read_file' && event.arguments?.path) {
                 const path = event.arguments.path as string;
                 if (path.includes('skills/research')) setCurrentStage('Preparing research...');
                 else if (path.includes('skills/script-writing')) setCurrentStage('Preparing script...');
                 else if (path.includes('skills/tts-generation')) setCurrentStage('Preparing speech generation...');
                 else if (path.includes('skills/music-generation')) setCurrentStage('Preparing music generation...');
                 else if (path.includes('skills/audio-mixing')) setCurrentStage('Preparing audio mixing...');
                 else if (path.includes('skills/metadata-generation')) setCurrentStage('Preparing metadata...');
                 else if (path.includes('skills/cover-image-generation')) setCurrentStage('Preparing cover image...');
               }

               setGenerationLogs(prev => [...prev, {
                 id: Math.random().toString(), timestamp, type: 'tool_call', name: event.name, args: event.arguments
               }]);
            } else if (event.type === "tool_result") {
               console.log("[Client] Processing tool_result event for:", event.name);
               let resultText = event.result || "";
               if (resultText.length > 4000) resultText = resultText.substring(0, 4000) + "...";
               setGenerationLogs(prev => [...prev, {
                 id: Math.random().toString(), timestamp, type: 'tool_result', name: event.name, result: resultText
               }]);
            } else if (event.type === "show_data" && event.data) {
               console.log("[Client] Received show_data payload! Updating UI selection and library.", event.data);
               generatedShow = transformShow({
                 ...event.data,
                 coverImage: event.data.coverImage || DEFAULT_COVER_IMAGE
               });
            }
          } catch (e) {
            console.error("Error parsing event:", e, dataStr);
          }
        }
      }

      // Add a slight delay for dramatic effect
      await new Promise(resolve => setTimeout(resolve, 2000));

      if (generatedShow) {
        const userShow = { ...generatedShow, isUserGenerated: true };
        
        // Persist to user's IndexedDB database
        try {
          await saveUserShow(userShow);
        } catch (e) {
          console.error("Error saving new show to IndexedDB:", e);
        }

        setSelectedShow(userShow);
        setLibrary(prev => [userShow, ...prev]);
        setGenerationComplete(true);
        setPrompt('');
        refreshQuota();
      }

    } catch (error: any) {
      if (error.name === 'AbortError') {
        console.log("Generation aborted by user");
        setGenerationLogs(prev => [...prev, {
          id: Math.random().toString(), timestamp: new Date().toISOString().split('T')[1].split('.')[0], type: 'info', content: 'Generation stopped by user.'
        }]);
      } else {
        console.error("Failed to generate show:", error);
        const errMsg = error instanceof Error ? error.message : "Unknown error";
        if (errMsg.toLowerCase().includes("quota") || errMsg.toLowerCase().includes("too_many_requests") || errMsg.toLowerCase().includes("resource_exhausted") || errMsg.toLowerCase().includes("limit")) {
          setHasQuotaError(true);
        }
        setGenerationLogs(prev => [...prev, {
          id: Math.random().toString(), timestamp: new Date().toISOString().split('T')[1].split('.')[0], type: 'error', content: `Error: ${errMsg}`
        }]);
      }
    }

    setIsGenerating(false);
  };

  const handleStop = async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    if (generationIdRef.current) {
      try {
        await studioAuthFetch('/api/cancel-show', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ generationId: generationIdRef.current })
        });
      } catch (err) {
        console.error("Failed to cancel show on server:", err);
      }
    }
    setIsGenerating(false);
  };

  const selectShow = (show: typeof MOCK_SHOW) => {
    setSelectedShow(show);
    setView('player');
    setCurrentTime(0);
    setIsPlaying(false);
  };

  const handleDeleteShow = async (show: any) => {
    try {
      await deleteUserShow(show.title);
    } catch (e) {
      console.error("Failed to delete show from IndexedDB:", e);
    }

    setLibrary(prev => {
      const updatedLib = prev.filter(s => s.title !== show.title);
      if (selectedShow.title === show.title) {
        if (updatedLib.length > 0) {
          setTimeout(() => setSelectedShow(updatedLib[0]), 0);
        } else {
          setTimeout(() => setSelectedShow(MOCK_SHOW), 0);
        }
      }
      return updatedLib;
    });
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const [isScrolledToBottom, setIsScrolledToBottom] = useState(true);

  const handleScroll = () => {
    if (scrollRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
      setIsScrolledToBottom(scrollHeight - scrollTop - clientHeight < 50);
    }
  };

  useEffect(() => {
    if (scrollRef.current && view === 'generating' && isScrolledToBottom) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [generationLogs, view, isScrolledToBottom]);

  if (!studioAuthChecked) {
    return (
      <div className="fixed inset-0 w-full h-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center font-sans">
        <ThemeAmbientBackground />
        <div className="relative z-10 flex items-center gap-3 text-sm font-medium text-[var(--text-muted)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
          <span>Connecting to hAI.RadioShow...</span>
        </div>
      </div>
    );
  }

  if (!studioToken) {
    return (
      <AuthGate
        needsSetup={studioNeedsSetup}
        themeId={themeId}
        onThemeChange={setThemeId}
        onAuthenticated={({ token, username, envManaged, gemini }) => {
          setStudioNeedsSetup(false);
          setStudioUsername(username);
          setStudioEnvManaged(envManaged);
          if (gemini) setGeminiStatus(gemini);
          setActiveStudioToken(token);
        }}
      />
    );
  }

  if (view === 'generating') {
    return (
      <div className="fixed inset-0 w-full h-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-6 overflow-hidden pb-10">
        <ThemeAmbientBackground />

        <div className="w-full max-w-4xl relative z-10 flex flex-col h-full overflow-hidden">
          <div className="flex items-center justify-between gap-4 pt-2 pb-4 shrink-0">
            <span className="text-base font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0">
              hAI.RadioShow
            </span>
            <ThemeSwitcher themeId={themeId} onChange={setThemeId} />
          </div>

          <div className="text-center space-y-3 mb-6 shrink-0">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-subtle)] shadow-2xl relative mb-2">
              <div className="absolute inset-0 rounded-full border border-[var(--accent-primary)]/40 animate-[spin_4s_linear_infinite]" />
              <Bot className="w-8 h-8 text-[var(--accent-primary)] animate-pulse" />
            </div>

            <h2 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              {generationComplete ? "Show Ready" : currentStage}
            </h2>
            <p className="text-[var(--text-muted)] font-medium text-sm max-w-lg mx-auto">Creating custom radio show about: "{activePrompt}"</p>
          </div>

          <div className="flex-1 overflow-hidden relative rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] backdrop-blur-md shadow-2xl flex flex-col">
            <div className="h-12 border-b border-[var(--border-subtle)] flex items-center px-6 gap-2 bg-[var(--bg-subtle)] shrink-0 justify-between">
               <div className="flex items-center gap-2">
                 <div className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
                 <div className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
                 <div className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
                 <span className="font-mono text-xs text-[var(--text-muted)] tracking-wider ml-3 font-semibold">Process Log</span>
               </div>
               {startTime && (
                 <div className="font-mono tabular-nums text-xs text-[var(--text-muted)] font-medium">
                   Elapsed: {formatElapsed(elapsedTime)} <span className="opacity-40">/</span> <span className="text-[var(--accent-primary)] font-bold">Est: ~5 mins</span>
                 </div>
               )}
            </div>

            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto no-scrollbar p-6 space-y-4"
            >
              <AnimatePresence>
                {generationLogs.map((log) => {
                  if (log.type === 'tool_call' && (!log.args || Object.keys(log.args).length === 0)) {
                    return null;
                  }

                  let prefix = 'Info';
                  let color = 'text-[var(--text-muted)]';
                  let Icon = Info;

                  if (log.type === 'tool_call') {
                     prefix = 'Action';
                     color = 'text-[var(--accent-primary)]';
                     Icon = Settings2;
                  } else if (log.type === 'tool_result') {
                     prefix = 'Result';
                     color = 'text-[var(--accent-secondary)]';
                     Icon = CheckCircle2;
                  } else if (log.type === 'thinking' || log.type === 'text') {
                     prefix = 'Log';
                     color = 'text-[var(--text-secondary)]';
                     Icon = TerminalSquare;
                  } else if (log.type === 'error') {
                     prefix = 'Error';
                     color = 'text-[var(--accent-danger)]';
                     Icon = Info;
                  }

                  return (
                    <motion.div
                      key={log.id}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      className="flex gap-4 md:gap-6 font-mono text-xs md:text-sm group"
                    >
                      <div className="w-16 shrink-0 text-[var(--text-muted)] tabular-nums text-right pt-0.5">
                        {log.timestamp}
                      </div>
                      <div className="flex gap-3 w-28 shrink-0 items-start pt-0.5">
                         <Icon className={`w-4 h-4 ${color} shrink-0`} />
                         <span className={`${color} font-bold uppercase tracking-wider text-[10px] mt-0.5 w-full`}>{prefix}</span>
                      </div>
                      <div className="flex-1 break-words whitespace-pre-wrap text-[var(--text-primary)] leading-relaxed max-w-2xl bg-[var(--bg-subtle)] px-3 py-2 -mt-2 rounded border border-transparent hover:border-[var(--border-subtle)] transition-colors">
                        {log.type === 'tool_call' ? (
                          <div className="space-y-2">
                            <div className="font-bold text-[var(--accent-primary)]">{humanizeToolName(log.name || '')}</div>
                            {log.name === 'read_file' && log.args?.path ? (
                              <div className="bg-[var(--bg-code)] p-3 rounded-lg text-[var(--text-secondary)] font-mono text-[10px] border border-[var(--border-subtle)]">
                                <span className="text-[var(--text-muted)]">path:</span> {log.args.path}
                              </div>
                            ) : log.name === 'list_files' && log.args?.path ? (
                              <div className="bg-[var(--bg-code)] p-3 rounded-lg text-[var(--text-secondary)] font-mono text-[10px] border border-[var(--border-subtle)]">
                                <span className="text-[var(--text-muted)]">path:</span> {log.args.path}
                              </div>
                            ) : log.args && log.args.command ? (
                              <pre className="bg-[var(--bg-code)] p-3 rounded-lg text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap font-mono text-[10px] border border-[var(--border-subtle)]">
                                {scrubText(log.args.command)}
                              </pre>
                            ) : log.args && log.args.code ? (
                              <div className="bg-[var(--bg-code)] p-3 rounded-lg text-[var(--text-secondary)] overflow-x-auto font-mono text-[10px] border border-[var(--border-subtle)]">
                                {log.args.language && <div className="text-[var(--text-muted)] mb-1">{log.args.language}</div>}
                                <pre className="whitespace-pre-wrap">{scrubText(log.args.code)}</pre>
                              </div>
                            ) : log.args && Object.keys(log.args).length > 0 ? (
                              <pre className="bg-[var(--bg-code)] p-3 rounded-lg text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap font-mono text-[10px] border border-[var(--border-subtle)]">
                                {scrubText(JSON.stringify(log.args, null, 2))}
                              </pre>
                            ) : null}
                          </div>
                        ) : log.type === 'tool_result' ? (
                          <div className="space-y-2">
                            <div className={`font-bold ${log.result?.includes('"error"') || log.result?.startsWith('Error:') ? 'text-[var(--accent-danger)]' : 'text-[var(--accent-secondary)]'}`}>
                              Result: {humanizeToolName(log.name || 'output')}
                            </div>
                            {formatToolResult(log.name, log.result)}
                          </div>
                        ) : (
                          renderMarkdown(scrubText(log.content || ''))
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>

              {isGenerating ? (
                <div className="flex flex-col items-center gap-6 pt-4">
                  <div className="flex gap-4 md:gap-6 font-mono text-xs md:text-sm opacity-70 w-full">
                     <div className="w-16 shrink-0" />
                     <div className="flex gap-3 w-28 shrink-0 items-start pt-0.5">
                       <Loader2 className="w-4 h-4 text-[var(--accent-primary)] shrink-0 animate-spin" />
                       <span className="text-[var(--accent-primary)] font-bold uppercase tracking-wider text-[10px] mt-0.5">Working</span>
                     </div>
                     <div className="flex-1">
                       <span className="inline-flex gap-1">
                         <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] animate-bounce" />
                         <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] animate-bounce delay-75" />
                         <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] animate-bounce delay-150" />
                       </span>
                     </div>
                  </div>
                  <button
                    onClick={handleStop}
                    className="px-6 py-2 bg-red-500/10 hover:bg-red-500/20 text-[var(--accent-danger)] rounded-xl font-bold text-xs tracking-wider transition-colors border border-red-500/25 cursor-pointer"
                  >
                    Stop Agent
                  </button>
                </div>
              ) : generationComplete ? (
                <div className="pt-8 pb-4 flex flex-col items-center gap-4">
                  <div className="text-[var(--accent-secondary)] font-bold tracking-wider text-sm mb-2 flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5" /> Show Ready
                  </div>
                  <div className="flex gap-4">
                    <button
                      onClick={() => {
                        setView('player');
                        setGenerationComplete(false);
                      }}
                      className="px-8 py-3 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-fg)] rounded-xl font-bold text-sm tracking-wide transition-colors cursor-pointer"
                    >
                      Listen Now
                    </button>
                    <button
                      onClick={downloadLogs}
                      className="px-8 py-3 bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl font-bold text-sm tracking-wide transition-colors cursor-pointer"
                    >
                      Download Logs
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center w-full">
                  {hasQuotaError && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="my-6 p-6 rounded-2xl bg-red-500/10 border border-red-500/25 backdrop-blur-md flex flex-col md:flex-row items-start gap-4 text-left max-w-2xl mx-auto w-full"
                    >
                      <div className="w-10 h-10 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center text-[var(--accent-danger)] shrink-0 mx-auto md:mx-0">
                        <ShieldAlert className="w-5 h-5" />
                      </div>
                      <div className="space-y-3 flex-1 text-center md:text-left">
                        <h4 className="font-bold text-[var(--accent-danger)] text-xs md:text-sm tracking-wide">API Quota Limit Reached</h4>
                        <p className="text-[var(--text-secondary)] text-xs leading-relaxed font-sans">
                          The current Gemini API key has run out of request quota for generating complete shows. Generating background soundscapes, distinct host voices, and cover artwork requires an active Gemini API key with available quota.
                        </p>
                        <div className="text-xs text-[var(--text-muted)] bg-[var(--bg-code)] p-3 rounded-lg font-sans space-y-1">
                          <div className="font-bold text-[var(--text-primary)]">How to unlock unlimited generations:</div>
                          <div>1. Configure <span className="font-mono text-[var(--accent-primary)] font-bold">GEMINI_API_KEY</span> in your environment or <span className="font-mono">.env</span>.</div>
                          <div>2. Use a billed Google Gemini API key and retry generation.</div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                  <div className="pt-4 pb-4 flex justify-center gap-4 w-full">
                    <button
                      onClick={() => setView('home')}
                      className="px-8 py-3 bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl font-bold text-sm tracking-wide transition-colors cursor-pointer"
                    >
                      Go Back
                    </button>
                    <button
                      onClick={downloadLogs}
                      className="px-8 py-3 bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl font-bold text-sm tracking-wide transition-colors cursor-pointer"
                    >
                      Download Logs
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (view === 'home') {
    const templateCategories = [
      { id: 'tech', label: 'Tech & AI' },
      { id: 'culture', label: 'Arts & Life' },
      { id: 'news', label: 'News & Sports' },
      { id: 'science', label: 'Science & Space' },
      { id: 'history', label: 'History & Mystery' },
      { id: 'gaming', label: 'Music & Gaming' }
    ] as const;

    const templates = {
      tech: [
        {
          title: "Daily Hacker Bites",
          desc: "Voice a digest of the top stories currently on Hacker News",
          prompt: "Generate a radio show called Daily Hacker Bites based on top Hacker News stories.",
          duration: "3"
        },
        {
          title: "GitHub Roundtable",
          desc: "Review the AlphaFold 3 repository and Google DeepMind's biology model",
          prompt: "Generate a radio show with a roundtable concept, educating listeners about https://github.com/google-deepmind/alphafold3.",
          duration: "3"
        }
      ],
      culture: [
        {
          title: "Philosophy Café",
          desc: "Host an atmospheric debate analyzing existentialism and humanity's future",
          prompt: "Generate a thought-provoking discussion in a cozy café setting discussing existential questions.",
          duration: "3"
        },
        {
          title: "Cinematic Reviews",
          desc: "Break down the visual style & legacy of iconic film directors",
          prompt: "Generate a talk radio segment analyzing the distinct visual styles of movie directors.",
          duration: "3"
        }
      ],
      news: [
        {
          title: "Sports Tournament Debate",
          desc: "Lively debate about preparations and predictions for a major tournament",
          prompt: "Generate a lively sports debate about preparations for a major upcoming tournament.",
          duration: "3"
        },
        {
          title: "Fintech Briefing",
          desc: "Explain decentralized finance developments and global stock market trends",
          prompt: "Generate a radio segment providing an interactive briefing on fintech and global markets.",
          duration: "3"
        }
      ],
      science: [
        {
          title: "Deep Space Dispatch",
          desc: "Explore exoplanet discoveries, Mars habitats, and next-gen telescopes",
          prompt: "Generate a late-night astronomy talk radio show discussing recent exoplanet discoveries and deep space missions with curious callers.",
          duration: "5"
        },
        {
          title: "Future Energy Lab",
          desc: "Unpack breakthroughs in nuclear fusion, solid-state batteries, and grid storage",
          prompt: "Generate an informative radio roundtable unpacking breakthroughs in nuclear fusion and next-generation battery storage.",
          duration: "5"
        }
      ],
      history: [
        {
          title: "Midnight Archives",
          desc: "Investigate forgotten maritime mysteries and lost ancient trade routes",
          prompt: "Generate an atmospheric late-night radio storytelling show investigating unsolved maritime mysteries and ancient trade routes.",
          duration: "5"
        },
        {
          title: "Retro Computing Hour",
          desc: "Relive the golden era of 1980s home computers, BBS networks, and demoscene craft",
          prompt: "Generate a nostalgic talk radio show celebrating 1980s home computers, early dial-up BBS culture, and classic hardware hacks.",
          duration: "3"
        }
      ],
      gaming: [
        {
          title: "Analog Synth Lounge",
          desc: "Dive into modular synthesizers, vinyl mastering, and ambient production craft",
          prompt: "Generate a laid-back music radio show exploring modular synthesizers, vinyl pressing craft, and ambient soundscapes.",
          duration: "3"
        },
        {
          title: "Indie Game Spotlight",
          desc: "Debate standout indie game mechanics, art direction, and solo-dev stories",
          prompt: "Generate an energetic talk radio episode spotlighting innovative indie game design, pixel art aesthetics, and memorable soundtracks.",
          duration: "3"
        }
      ]
    };

    return (
      <div className="fixed inset-0 w-full h-full bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden font-sans select-none flex flex-col">
        <ThemeAmbientBackground />

        <div className="relative z-10 w-full h-full overflow-y-auto">
          <div className="max-w-4xl mx-auto space-y-12 p-6 md:p-14">
            {/* Top Bar */}
            <header className="flex items-center justify-between gap-8 pb-4 border-b border-[var(--border-subtle)]">
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  setView('home');
                }}
                className="text-lg font-extrabold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 flex items-center gap-2.5"
              >
                <Radio className="w-5 h-5 text-[var(--accent-primary)] shrink-0" />
                <span>hAI.RadioShow</span>
              </a>

              <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--text-secondary)]">
                <a href="#generator" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
                  Studio
                </a>
                <a href="#templates" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
                  Templates
                </a>
                <a href="#library-section" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
                  Library
                </a>
              </nav>

              <div className="flex items-center gap-2 shrink-0">
                <ThemeSwitcher themeId={themeId} onChange={setThemeId} />
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="relative px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  title="Studio Settings & Gemini API Key"
                >
                  <Key className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  <span className="hidden sm:inline">Settings</span>
                  {geminiStatus && !geminiStatus.configured && (
                    <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleStudioSignOut}
                  className="p-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
                  title={`Sign Out (${studioUsername})`}
                  aria-label="Sign Out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </header>

            {geminiStatus && !geminiStatus.configured && (
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--bg-surface)] border border-amber-500/35 backdrop-blur-md">
                <div className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                  <Key className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-[var(--text-primary)]">Gemini API Key required:</strong> Open Settings to enter your Gemini API key before generating radio shows.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="px-3.5 py-1.5 rounded-xl bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)] font-bold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Configure Key
                </button>
              </div>
            )}

            {/* Optional Signed-In Account Bar */}
            {requiresAuth && (authLoading || currentUser) && (
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 backdrop-blur-md">
                <div className="flex items-center gap-3">
                  {authLoading ? (
                    <div className="flex items-center gap-2 text-xs font-medium font-mono text-[var(--text-muted)]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                      <span>Checking session...</span>
                    </div>
                  ) : currentUser ? (
                    <div className="flex items-center gap-3">
                      {currentUser.photoURL ? (
                        <img
                          src={currentUser.photoURL}
                          alt={currentUser.displayName || 'User'}
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded-full border border-[var(--border-strong)] shadow-sm"
                        />
                      ) : (
                        <div className="w-7 h-7 rounded-full bg-[var(--accent-primary)] border border-[var(--border-strong)] flex items-center justify-center text-xs font-bold text-white">
                          {currentUser.displayName ? currentUser.displayName[0].toUpperCase() : 'U'}
                        </div>
                      )}
                      <div className="flex flex-col">
                        <span className="text-xs font-bold text-[var(--text-primary)] leading-tight">
                          {currentUser.displayName || "Google User"}
                        </span>
                        <span className="text-[11px] font-medium font-mono text-[var(--text-muted)] leading-none mt-0.5">
                          {currentUser.email}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="ml-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] px-3 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        Sign Out
                      </button>
                    </div>
                  ) : null}
                </div>

                {currentUser && quota && !quota.unlimited && (
                  <div className="text-xs font-medium font-mono tabular-nums text-[var(--text-secondary)]">
                    Daily allowance: {quota.remaining}/{quota.limit} shows available
                  </div>
                )}
              </div>
            )}

            {/* Hero / Generator */}
            <section id="generator" className="space-y-8">
              <div className="text-center space-y-3 mb-8 select-none">
                <motion.h1
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-4xl md:text-6xl font-extrabold tracking-tight text-[var(--text-primary)] leading-[1.12] text-balance"
                >
                  Create on <span className="text-gradient-io">hAI.RadioShow</span>
                </motion.h1>
                <p className="text-[var(--text-muted)] text-sm md:text-base font-medium font-sans max-w-xl mx-auto">
                  Turn any topic, repository, or headline into a full multi-speaker broadcast with custom music and synced transcript.
                </p>
              </div>

              <form onSubmit={(e) => {
                if (isQuotaExhausted) {
                  e.preventDefault();
                  return;
                }
                handleGenerate(e);
              }} className="space-y-4">
                {isQuotaExhausted && (!requiresAuth || currentUser) ? (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-red-500/30 backdrop-blur-md flex items-center gap-3 text-[var(--text-primary)] text-xs font-semibold"
                  >
                    <ShieldAlert className="w-5 h-5 text-[var(--accent-danger)] shrink-0 font-sans" />
                    <span>Your daily quota of {quota?.limit} generations has been reached. Please come back tomorrow to generate more custom radio shows.</span>
                  </motion.div>
                ) : null}

                <div className="relative group/box">
                  <div
                    className="relative bg-[var(--bg-surface)] backdrop-blur-3xl border border-[var(--border-subtle)] rounded-3xl p-4 flex flex-col gap-3 group-focus-within/box:border-[var(--border-strong)] transition-all duration-200 shadow-xl"
                  >
                    <div className="w-full">
                      <textarea
                        rows={2}
                        placeholder="I want a talk radio show about..."
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        className="w-full bg-transparent p-2 text-sm md:text-base font-normal text-[var(--text-primary)] focus:outline-none placeholder:text-[var(--text-dim)] resize-none min-h-[54px] leading-relaxed"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between border-t border-[var(--border-subtle)] pt-3 mt-1 gap-4">
                      {/* Left controls */}
                      <div className="flex flex-wrap items-center gap-2.5">
                        {/* Duration Selector */}
                        <div className="flex items-center gap-2 bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 hover:bg-[var(--bg-surface-hover)] transition-colors relative focus-within:ring-2 focus-within:ring-[var(--accent-primary)]">
                          <Clock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                          <select
                            aria-label="Show duration"
                            value={targetDuration}
                            onChange={(e) => setTargetDuration(e.target.value)}
                            className="bg-transparent border-none text-xs font-semibold text-[var(--text-secondary)] focus:outline-none focus:ring-0 cursor-pointer appearance-none pr-1"
                          >
                            <option value="3">3 Min</option>
                            <option value="5">5 Min</option>
                            <option value="10">10 Min</option>
                            <option value="15">15 Min</option>
                          </select>
                        </div>

                        {/* Mood Selector */}
                        <div className="flex items-center gap-2 bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 hover:bg-[var(--bg-surface-hover)] transition-colors relative focus-within:ring-2 focus-within:ring-[var(--accent-primary)]">
                          <List className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                          <select
                            aria-label="Show mood"
                            value={targetMood}
                            onChange={(e) => setTargetMood(e.target.value)}
                            className="bg-transparent border-none text-xs font-semibold text-[var(--text-secondary)] focus:outline-none focus:ring-0 cursor-pointer appearance-none pr-1"
                          >
                            <option value="Informative">Informative</option>
                            <option value="Conversational">Conversational</option>
                            <option value="Late Night Chill">Late Night Chill</option>
                            <option value="Hype & Energetic">Energetic</option>
                            <option value="Investigative">Investigative</option>
                            <option value="Comedy & Banter">Comedy & Banter</option>
                            <option value="Storytelling">Storytelling</option>
                            <option value="Experimental">Experimental</option>
                          </select>
                        </div>
                      </div>

                      {/* Right action button */}
                      {requiresAuth && !currentUser ? (
                        <button
                          type="button"
                          onClick={handleSignIn}
                          className="px-5 py-2.5 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)] rounded-xl font-bold text-xs transition-colors inline-flex items-center justify-center gap-2.5 cursor-pointer shadow-md whitespace-nowrap shrink-0"
                        >
                          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22c-.22-.66-.35-1.36-.35-2.09z" fill="#FBBC05" />
                            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                          </svg>
                          Sign In with Google
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={isGenerating || isQuotaExhausted}
                          className="px-6 py-2.5 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-50 rounded-xl font-bold text-xs transition-colors inline-flex items-center justify-center gap-2 group cursor-pointer shadow-md whitespace-nowrap shrink-0"
                        >
                          {isGenerating ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Generating
                            </>
                          ) : (
                            <>
                              Generate Show
                              <Sparkles className="w-3.5 h-3.5 transition-transform duration-200 group-hover:scale-110" />
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Sub-generation time & privacy guideline */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-2 text-xs text-[var(--text-muted)]">
                  <span>
                    Each radio show generation takes <strong className="text-[var(--text-secondary)] font-semibold">~5 minutes</strong> to research and voice.
                  </span>
                  <span>Please do not submit sensitive or personal information.</span>
                </div>
              </form>

              {/* Show Theme Templates Panel */}
              <div id="templates" className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-3xl p-5 flex flex-col gap-4 backdrop-blur-md">
                <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs font-bold tracking-wide text-[var(--text-secondary)]">
                      Show Templates
                    </span>
                    <span className="text-xs text-[var(--text-muted)]">
                      Pick a topic theme to prefill the studio
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 p-1 bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-xl">
                    {templateCategories.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategory(cat.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          selectedCategory === cat.id
                            ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] shadow-sm'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {templates[selectedCategory].map((tmpl) => (
                    <button
                      key={tmpl.title}
                      type="button"
                      onClick={() => {
                        if (isQuotaExhausted) return;
                        setPrompt(tmpl.prompt);
                        setTargetDuration(tmpl.duration);
                        document.querySelector('form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }}
                      disabled={isGenerating || isQuotaExhausted}
                      className="text-left p-4 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] transition-colors duration-150 group relative overflow-hidden cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[var(--text-primary)] transition-colors">
                          {tmpl.title}
                        </span>
                        <span className="text-xs text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-transform group-hover:translate-x-0.5 font-bold">→</span>
                      </div>
                      <p className="text-xs text-[var(--text-muted)] mt-1.5 font-medium leading-relaxed group-hover:text-[var(--text-secondary)] transition-colors">
                        {tmpl.desc}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Library */}
            <section className="space-y-6 pt-4">
              <div className="space-y-1">
                <h3 id="library-section" className="text-xl md:text-2xl font-bold tracking-tight text-[var(--text-primary)]">Radio Show Library</h3>
                <p className="text-xs text-[var(--text-muted)] font-medium leading-relaxed">
                  Play and explore pre-generated broadcasts or shows created in your studio.
                </p>
              </div>
              <div className="space-y-4 pb-24">
              {library.map((show, i) => (
                <motion.div
                  key={show.title}
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.08 }}
                  onClick={() => selectShow(show)}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      selectShow(show);
                    }
                  }}
                  style={{
                    background: 'linear-gradient(135deg, var(--bg-card-from), var(--bg-card-to))',
                  }}
                  className="group cursor-pointer flex flex-col sm:flex-row gap-6 sm:gap-8 p-4 sm:p-6 rounded-3xl hover:border-[var(--border-strong)] border border-[var(--border-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] transition-all relative overflow-hidden shadow-xl backdrop-blur-md"
                >
                  <div className="w-full h-48 sm:w-32 sm:h-32 md:w-40 md:h-40 rounded-2xl overflow-hidden relative shrink-0 shadow-inner bg-[var(--bg-code)]">
                    <img src={show.coverImage} referrerPolicy="no-referrer" className="w-full h-full object-cover transition-all duration-500 opacity-100 group-hover:opacity-75" alt={show.title} />
                    <div className="absolute inset-0 bg-transparent group-hover:bg-black/45 transition-colors duration-300" />
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                      <div className="w-11 h-11 rounded-full bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] flex items-center justify-center shadow-lg">
                        <Play className="w-5 h-5 fill-current translate-x-0.5" />
                      </div>
                    </div>
                  </div>
                  <div className="flex-1 flex flex-col justify-center space-y-3.5 w-full min-w-0">
                    <div className="flex justify-between items-start gap-4">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <h4 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] transition-colors text-balance break-words">{show.title}</h4>
                        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--text-muted)] font-mono tabular-nums">
                          <span>{formatTime(show.duration)}</span>
                          <span aria-hidden="true">·</span>
                          <span>Host: {show.host}</span>
                        </div>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button
                          onClick={(e) => handleDownload(e, show)}
                          className="w-10 h-10 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)] transition-colors shrink-0 z-10 relative cursor-pointer"
                          title="Download Show Bundle"
                          aria-label={`Download ${show.title}`}
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        {show.isUserGenerated && (
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleDeleteShow(show);
                            }}
                            className="w-10 h-10 rounded-xl bg-red-500/15 hover:bg-red-500/25 flex items-center justify-center text-[var(--accent-danger)] transition-colors shrink-0 z-10 relative cursor-pointer"
                            title="Delete Show"
                            aria-label={`Delete ${show.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs sm:text-sm md:text-base text-[var(--text-secondary)] font-normal leading-relaxed max-w-2xl line-clamp-2 md:line-clamp-none">
                      {show.summary}
                    </p>
                  </div>
                </motion.div>
              ))}
            </div>
          </section>
          </div>
        </div>

        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          username={studioUsername}
          envManaged={studioEnvManaged}
          geminiStatus={geminiStatus}
          authFetch={studioAuthFetch}
          onGeminiStatusChange={setGeminiStatus}
          onTokenRotated={(newToken) => setActiveStudioToken(newToken)}
          onSignOut={handleStudioSignOut}
        />
      </div>
    );
  }

  if (sharedShowLoading) {
    return (
      <div className="fixed inset-0 w-full h-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-6 overflow-hidden">
        <ThemeAmbientBackground />
        <div className="space-y-6 text-center max-w-md relative z-10 w-full">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-subtle)] relative">
            <div className="absolute inset-0 rounded-full border border-[var(--accent-primary)]/40 animate-[spin_6s_linear_infinite]" />
            <Loader2 className="w-10 h-10 text-[var(--accent-primary)] animate-spin" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Retrieving Shared Station...</h2>
            <p className="text-[var(--text-muted)] text-sm font-medium leading-relaxed">Connecting to hAI.RadioShow and loading shared broadcast data...</p>
          </div>
        </div>
      </div>
    );
  }

  if (sharedShowError) {
    return (
      <div className="fixed inset-0 w-full h-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-6 overflow-hidden">
        <ThemeAmbientBackground />
        <div className="space-y-8 text-center max-w-md relative z-10 p-8 rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] backdrop-blur-md shadow-2xl w-full">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-red-500/10 border border-red-500/25">
            <AlertCircle className="w-8 h-8 text-[var(--accent-danger)]" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Playback Error</h2>
            <p className="text-[var(--text-secondary)] text-sm font-medium leading-relaxed">{sharedShowError}</p>
          </div>
          <button
            onClick={remixSharedShow}
            className="w-full py-3.5 px-6 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-fg)] font-bold rounded-2xl transition-colors text-xs shadow-lg cursor-pointer"
          >
            Generate your own radio show
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 w-full h-full bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden font-sans select-none flex flex-col">
      <ThemeAmbientBackground />

      <div className="absolute inset-0 z-10 w-full h-full flex flex-col lg:flex-row">

        {/* Left Column: Branding & Meta */}
        <aside className="w-full lg:w-[380px] h-[88px] lg:h-full border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] flex flex-col bg-[var(--bg-sidebar)] backdrop-blur-3xl shrink-0">

          {/* MOBILE ONLY BRANDING ROW */}
          <div className="flex lg:hidden items-center justify-between px-4 h-full w-full gap-2.5">
            <button
              onClick={isSharedPlaybackMode ? remixSharedShow : () => setView('home')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] active:scale-95 transition-all text-xs font-bold cursor-pointer border border-[var(--border-subtle)] shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <div className="flex-1 flex items-center gap-2.5 min-w-0 bg-[var(--bg-subtle)] border border-[var(--border-subtle)] px-2.5 py-1.5 rounded-2xl">
              <div className="w-9 h-9 rounded-xl overflow-hidden shrink-0 border border-[var(--border-subtle)]">
                <img
                  src={selectedShow.coverImage}
                  referrerPolicy="no-referrer"
                  alt={selectedShow.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-xs font-bold text-[var(--text-primary)] truncate">{selectedShow.title}</h4>
                <p className="text-[11px] text-[var(--text-muted)] font-medium truncate">
                  {selectedShow.host}
                </p>
              </div>
            </div>

            <ThemeSwitcher themeId={themeId} onChange={setThemeId} compact />
          </div>

          {/* DESKTOP ONLY BRANDING COLUMN */}
          <div className="hidden lg:flex flex-col h-full overflow-hidden">
            <div className="p-8 pb-5 flex items-center justify-between gap-2 shrink-0">
              <button
                onClick={isSharedPlaybackMode ? remixSharedShow : () => setView('home')}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors text-xs font-semibold cursor-pointer border border-[var(--border-subtle)] group inline-flex whitespace-nowrap shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
                <span>Studio</span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <ThemeSwitcher themeId={themeId} onChange={setThemeId} />
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="relative p-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  title="Studio Settings & Gemini API Key"
                  aria-label="Studio Settings"
                >
                  <Key className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  {geminiStatus && !geminiStatus.configured && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 absolute top-1.5 right-1.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto scrollbar-hide px-8 pb-10 space-y-8">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-muted)] mb-3">
                  <Radio className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  <span>hAI.RadioShow</span>
                </div>

                {(() => {
                  const titleStr = selectedShow.title.toUpperCase();
                  const words = titleStr.split(' ');

                  const lines: string[] = [];
                  let current: string[] = [];

                  words.forEach((word) => {
                    if (current.length === 0) {
                      current.push(word);
                    } else {
                      const candidate = [...current, word].join(' ');
                      if (candidate.length <= 12) {
                        current.push(word);
                      } else {
                        lines.push(current.join(' '));
                        current = [word];
                      }
                    }
                  });
                  if (current.length > 0) {
                    lines.push(current.join(' '));
                  }

                  const gradientClasses = activeTheme.titleGradients;

                  return (
                    <h1 className="text-3xl xl:text-4xl font-black tracking-tighter leading-[0.94] mt-1 mb-7 flex flex-col items-start gap-1 uppercase font-sans select-none">
                      {lines.map((line, idx) => {
                        const gradientClass = gradientClasses[idx % gradientClasses.length];
                        return (
                          <span key={idx} className={`block ${gradientClass}`}>
                            {line}
                          </span>
                        );
                      })}
                    </h1>
                  );
                })()}

                <div className="relative w-full aspect-square rounded-3xl overflow-hidden shadow-2xl mb-8 border border-[var(--border-subtle)] group bg-[var(--bg-code)]">
                  <img
                    src={selectedShow.coverImage}
                    referrerPolicy="no-referrer"
                    alt={selectedShow.title}
                    className="w-full h-full object-cover transition-transform duration-[1600ms] group-hover:scale-110"
                  />
                </div>

                <div className="space-y-6">
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-2">
                      <span className="w-4 h-[1px] bg-[var(--accent-primary)]" /> Episode
                    </h3>
                    <p className="text-lg font-bold leading-snug text-[var(--text-primary)]">{selectedShow.title}</p>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-2">
                      <span className="w-4 h-[1px] bg-[var(--accent-secondary)]" /> Summary
                    </h3>
                    <p className="text-sm leading-relaxed text-[var(--text-secondary)] font-normal">
                      {selectedShow.summary}
                    </p>
                  </div>
                </div>
              </div>

              <div className="pt-8 border-t border-[var(--border-subtle)] space-y-4">
                 <h3 className="text-xs font-semibold text-[var(--text-muted)]">Library</h3>
                 <div className="space-y-2.5">
                  {library.map((show) => (
                    <button
                      key={show.title}
                      onClick={() => selectShow(show)}
                      className={`w-full text-left group transition-colors p-3.5 rounded-2xl border cursor-pointer ${
                        selectedShow.title === show.title
                          ? 'bg-[var(--bg-surface-hover)] border-[var(--border-strong)]'
                          : 'border-transparent hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <h4 className={`text-sm font-bold transition-colors ${selectedShow.title === show.title ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'}`}>{show.title}</h4>
                      <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[var(--text-muted)] mt-1.5">
                        <Clock className="w-3 h-3" /> {formatTime(show.duration)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </aside>

        {/* Right Column: Transcript */}
        <div className="flex-1 w-full flex flex-col overflow-hidden bg-[var(--bg-transcript)]">

          {/* Transcript Section */}
          <div className="flex-1 overflow-hidden relative">
            <div
              className="absolute inset-x-0 top-0 h-16 z-20 pointer-events-none"
              style={{
                background: 'linear-gradient(to bottom, var(--bg-transcript-fade), transparent)',
              }}
            />

            <Transcript
              transcript={selectedShow.transcript}
              currentTime={currentTime}
              onSeek={seek}
            />
          </div>

          {/* Centered CTA Banner for Shared Playback */}
          {isSharedPlaybackMode && (
            <div className="hidden md:flex px-4 md:px-8 pt-4 z-20 justify-center shrink-0 w-full max-w-3xl mx-auto">
              <div className="bg-[var(--bg-surface-strong)] border border-[var(--border-strong)] backdrop-blur-md px-6 py-4 rounded-3xl flex flex-col md:flex-row items-center gap-4 shadow-2xl w-full justify-between">
                <div className="text-left">
                  <span className="text-xs font-bold text-[var(--text-primary)] block">Listening to a shared hAI.RadioShow broadcast</span>
                  <span className="text-[11px] text-[var(--text-muted)] block">Create your own multi-speaker show in minutes</span>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full md:w-auto">
                  <button
                    onClick={remixSharedShow}
                    className="w-full sm:w-auto bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-fg)] font-bold text-xs px-5 py-3 rounded-xl transition-colors cursor-pointer inline-flex items-center gap-2 justify-center shadow-md shrink-0 whitespace-nowrap"
                  >
                    <span>Generate your own show</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Player Bar */}
          <div className="p-2 md:p-6 pb-3 md:pb-8 mt-auto space-y-3 max-w-6xl mx-auto w-full z-30">
            {/* Collapsible Mobile Disclaimer & CTA Banner */}
            {mobileDisclaimerExpanded && (
              <div className="block md:hidden border border-[var(--border-subtle)] bg-[var(--bg-surface-strong)] backdrop-blur-md rounded-2xl p-4 space-y-3 shadow-xl relative z-30 select-none">
                <div className="space-y-3 relative">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      {isSharedPlaybackMode ? 'Shared Radio Show' : 'hAI.RadioShow Broadcast'}
                    </span>

                    <button
                      onClick={() => setMobileDisclaimerExpanded(false)}
                      className="flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] font-semibold text-xs px-2.5 py-1 bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-lg transition-colors cursor-pointer"
                    >
                      <span>Hide</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl space-y-1">
                    <div className="flex items-center gap-1.5 text-[var(--accent-warn)] font-bold text-xs">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>Disclaimer</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] font-normal font-sans">
                      This simulated broadcast is AI-generated user content. All hosts, voices, and scripts are synthetic and fictional.
                    </p>
                  </div>

                  {isSharedPlaybackMode && (
                    <div className="pt-1 flex flex-col gap-2">
                      <button
                        onClick={remixSharedShow}
                        className="w-full bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-fg)] font-bold text-xs h-11 rounded-xl transition-colors cursor-pointer inline-flex items-center gap-2 justify-center"
                      >
                        <span>Generate your own radio show</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Desktop Disclaimer Card */}
            <div id="ai-disclaimer-card" className="hidden md:block p-3.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] space-y-1 shadow-lg backdrop-blur-2xl relative">
              <div className="flex items-center gap-1.5 text-[var(--accent-warn)] font-bold text-xs">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>Synthetic Broadcast Notice</span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-muted)] font-normal font-sans">
                This simulated broadcast is user-generated content produced on hAI.RadioShow. All hosts, voices, and scripts are synthetic and fictional.
              </p>
            </div>

            <div className="bg-[var(--bg-surface-strong)] backdrop-blur-3xl border border-[var(--border-subtle)] rounded-3xl p-3 md:p-4 md:px-6 relative z-30 shadow-2xl">
              <div className="flex flex-row items-center gap-3 md:gap-4 relative z-10 w-full max-w-6xl mx-auto">
                {/* Play Button */}
                <button
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause broadcast' : 'Play broadcast'}
                  className="w-11 h-11 md:w-14 md:h-14 shrink-0 rounded-full flex items-center justify-center bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)] active:scale-95 transition-all shadow-lg cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-4 h-4 md:w-5 md:h-5 fill-current" /> : <Play className="w-4 h-4 md:w-5 md:h-5 fill-current translate-x-0.5" />}
                </button>

                {/* Progress & Metadata */}
                <div className="flex-1 min-w-0 flex flex-col justify-center gap-1.5 md:gap-2 px-1 md:px-5">
                  <div className="flex flex-col md:flex-row md:items-baseline md:gap-3 text-left">
                    <div className="flex items-center gap-2 max-w-full">
                      <span className="text-[var(--text-primary)] text-xs md:text-sm font-bold truncate block">
                        {selectedShow.title}
                      </span>
                      <button
                        onClick={() => setMobileDisclaimerExpanded(!mobileDisclaimerExpanded)}
                        className="md:hidden flex items-center gap-1 text-[10px] font-semibold text-[var(--accent-warn)] bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-md shrink-0 transition-colors cursor-pointer"
                      >
                        <Info className="w-2.5 h-2.5" />
                        <span>{mobileDisclaimerExpanded ? 'Hide' : 'Info'}</span>
                      </button>
                    </div>
                    <span className="text-[var(--text-muted)] text-xs font-medium truncate mt-0.5 md:mt-0">
                      {selectedShow.transcript.find(l => currentTime >= l.start && currentTime < l.end)?.speaker || selectedShow.host}
                    </span>
                  </div>

                  <div className="w-full flex items-center gap-2 md:gap-3">
                    <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)] font-semibold w-10 text-right select-none">
                      {formatTime(currentTime)}
                    </span>

                    <div className="h-1 flex-1 bg-[var(--border-subtle)] rounded-full overflow-hidden relative group/timeline">
                      <input
                        type="range"
                        aria-label="Seek timeline"
                        min="0"
                        max={selectedShow.duration}
                        value={currentTime}
                        onChange={(e) => seek(Number(e.target.value))}
                        className="absolute inset-0 opacity-0 z-10 cursor-pointer w-full h-full"
                      />
                      <motion.div
                        className="h-full bg-[var(--accent-primary)] rounded-full"
                        style={{ width: `${progress * 100}%` }}
                      />
                    </div>

                    <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)] font-semibold w-10 text-left select-none">
                      {formatTime(selectedShow.duration)}
                    </span>
                  </div>
                </div>

                {/* Extra Controls */}
                <div className="flex items-center gap-1.5 md:gap-3 shrink-0">
                  <button
                    onClick={() => setMobileDisclaimerExpanded(!mobileDisclaimerExpanded)}
                    className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer border md:hidden ${
                      mobileDisclaimerExpanded
                        ? 'bg-[var(--bg-surface-hover)] text-[var(--accent-primary)] border-[var(--border-strong)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                    title={mobileDisclaimerExpanded ? 'Hide Info' : 'Show Info'}
                  >
                    <Info className="w-3.5 h-3.5" />
                  </button>
                  {isSharingEnabled && (
                    <button
                      onClick={handleShare}
                      className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer border border-[var(--border-subtle)]"
                      title="Share Radio Show Link"
                      aria-label="Share Radio Show Link"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    onClick={(e) => handleDownload(e, selectedShow)}
                    className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer border border-[var(--border-subtle)]"
                    title="Download Show Bundle"
                    aria-label="Download Show Bundle"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <div className="w-[1px] h-6 bg-[var(--border-subtle)] mx-1 hidden md:block" />
                  <div className="items-center gap-2 hidden md:flex">
                    <Volume2 className="w-4 h-4 text-[var(--text-muted)]" />
                    <div className="w-20 h-1 bg-[var(--border-subtle)] rounded-full overflow-hidden relative group/vol cursor-pointer">
                      <input
                        type="range"
                        aria-label="Volume"
                        min="0"
                        max="1"
                        step="0.01"
                        value={volume}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setVolume(v);
                          if (audioRef.current) audioRef.current.volume = v;
                        }}
                        className="absolute inset-0 opacity-0 z-10 cursor-pointer w-full h-full"
                      />
                      <div className="h-full bg-[var(--text-secondary)] group-hover/vol:bg-[var(--accent-primary)] transition-colors rounded-r-full" style={{ width: `${volume * 100}%` }}></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SHARING MODAL OVERLAY */}
      <AnimatePresence>
        {isShareModalOpen && (
          <div
            onClick={() => setIsShareModalOpen(false)}
            className="fixed inset-0 bg-black/75 backdrop-blur-lg flex items-center justify-center p-4 z-50 overflow-hidden"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: "spring", duration: 0.4 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg bg-[var(--bg-surface-strong)] border border-[var(--border-strong)] rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl relative overflow-x-hidden overflow-y-auto max-h-[85vh]"
            >
              <div className="flex justify-between items-start">
                <div className="space-y-1">
                  <h3 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Share Radio Show Link</h3>
                </div>
                <button
                  onClick={() => setIsShareModalOpen(false)}
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors text-xs font-bold px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-subtle)] cursor-pointer"
                >
                  Close
                </button>
              </div>

               {sharingInProgress ? (
                <div className="py-8 flex flex-col items-center justify-center space-y-5">
                  <div className="relative">
                    <div className="absolute inset-0 rounded-full border border-[var(--accent-primary)]/30 animate-[spin_3s_linear_infinite]" />
                    <Loader2 className="w-10 h-10 text-[var(--accent-primary)] animate-spin" />
                    <div className="absolute inset-x-0 h-full flex items-center justify-center text-[10px] font-mono tabular-nums font-bold text-[var(--text-primary)]">
                      {uploadProgress}%
                    </div>
                  </div>
                  <div className="text-center space-y-3 w-full max-w-xs mx-auto">
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-[var(--text-primary)]">{uploadStatus}</p>
                      <p className="text-xs text-[var(--text-muted)]">Uploading audio stream and cover artwork...</p>
                    </div>
                    <div className="w-full h-1.5 bg-[var(--bg-subtle)] rounded-full overflow-hidden border border-[var(--border-subtle)]">
                      <div
                        className="h-full bg-[var(--accent-primary)] transition-all duration-300 ease-out"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                </div>
              ) : shareUrl ? (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <p className="text-xs text-[var(--text-secondary)] font-medium leading-relaxed">
                      Anyone with this link can stream this hAI.RadioShow episode and browse the synced transcript.
                    </p>
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      Note: this link expires in 7 days.
                    </p>
                  </div>

                  <div className="flex gap-2 items-center bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-2 rounded-2xl">
                    <input
                      type="text"
                      readOnly
                      value={shareUrl}
                      className="flex-1 bg-transparent border-0 outline-none p-2 font-mono text-xs text-[var(--text-primary)] select-all"
                    />
                    <button
                      onClick={copyShareUrl}
                      className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer ${
                        copySuccess
                          ? 'bg-[var(--accent-secondary)] text-white'
                          : 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)]'
                      }`}
                    >
                      {copySuccess ? (
                        <>
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex gap-2 pt-2">
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 py-3 rounded-2xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] flex items-center justify-center gap-1.5 text-xs font-bold text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <span>Open Share Link</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              ) : (
                <div className="py-2 space-y-4">
                  <div className="p-4 bg-red-500/10 border border-red-500/25 rounded-2xl flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-[var(--accent-danger)]" />
                    <div className="space-y-1 overflow-hidden w-full">
                      <p className="text-sm font-bold text-[var(--accent-danger)]">Failed to build shareable link</p>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed font-mono mt-1.5 break-words max-h-36 overflow-y-auto p-2 bg-[var(--bg-code)] rounded border border-[var(--border-subtle)]">
                        {sharingError || "The sharing server could not save the file payload. Please try again or verify your connectivity."}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={handleShare}
                    className="w-full py-3 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-fg)] font-bold text-xs rounded-xl cursor-pointer transition-colors"
                  >
                    Retry Publishing
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        username={studioUsername}
        envManaged={studioEnvManaged}
        geminiStatus={geminiStatus}
        authFetch={studioAuthFetch}
        onGeminiStatusChange={setGeminiStatus}
        onTokenRotated={(newToken) => setActiveStudioToken(newToken)}
        onSignOut={handleStudioSignOut}
      />

      <audio
        ref={audioRef}
        src={selectedShow.audioUrl}
        onTimeUpdate={onTimeUpdate}
        onEnded={() => setIsPlaying(false)}
        className="hidden"
      />
    </div>
  );
}
