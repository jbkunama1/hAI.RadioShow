import React, { useState, useEffect } from 'react';
import {
  X, Key, Lock, Eye, EyeOff, CheckCircle2, AlertCircle, Trash2, Loader2, LogOut, ShieldCheck
} from 'lucide-react';
import { StudioGeminiStatus } from './AuthGate';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  username: string;
  envManaged: boolean;
  geminiStatus: StudioGeminiStatus | null;
  authFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  onGeminiStatusChange: (status: StudioGeminiStatus) => void;
  onTokenRotated: (newToken: string) => void;
  onSignOut: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  username,
  envManaged,
  geminiStatus,
  authFetch,
  onGeminiStatusChange,
  onTokenRotated,
  onSignOut,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [clearingKey, setClearingKey] = useState(false);
  const [keyMessage, setKeyMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setApiKeyInput('');
      setShowApiKey(false);
      setKeyMessage(null);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordMessage(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyMessage(null);
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setKeyMessage({ type: 'error', text: 'Please paste a Gemini API key first.' });
      return;
    }

    setSavingKey(true);
    try {
      const res = await authFetch('/api/settings/gemini-key', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setKeyMessage({ type: 'error', text: data?.error || 'Could not save API key.' });
        return;
      }
      if (data?.gemini) {
        onGeminiStatusChange(data.gemini);
      }
      setApiKeyInput('');
      setShowApiKey(false);
      setKeyMessage({ type: 'success', text: 'Gemini API key encrypted and saved on the server.' });
    } catch (err: any) {
      setKeyMessage({ type: 'error', text: err?.message || 'Failed to save API key.' });
    } finally {
      setSavingKey(false);
    }
  };

  const handleClearKey = async () => {
    setKeyMessage(null);
    setClearingKey(true);
    try {
      const res = await authFetch('/api/settings/gemini-key', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setKeyMessage({ type: 'error', text: data?.error || 'Could not remove saved key.' });
        return;
      }
      if (data?.gemini) {
        onGeminiStatusChange(data.gemini);
      }
      setKeyMessage({
        type: 'success',
        text: data?.gemini?.envConfigured
          ? 'Saved key removed. Falling back to container environment variable.'
          : 'Saved Gemini API key removed from server.',
      });
    } catch (err: any) {
      setKeyMessage({ type: 'error', text: err?.message || 'Failed to remove saved key.' });
    } finally {
      setClearingKey(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMessage(null);
    if (!currentPassword || !newPassword) {
      setPasswordMessage({ type: 'error', text: 'Please fill in both password fields.' });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordMessage({ type: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordMessage({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setSavingPassword(true);
    try {
      const res = await authFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPasswordMessage({ type: 'error', text: data?.error || 'Could not update password.' });
        return;
      }
      if (data?.token) {
        onTokenRotated(data.token);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordMessage({ type: 'success', text: 'Password updated. All other sessions were signed out.' });
    } catch (err: any) {
      setPasswordMessage({ type: 'error', text: err?.message || 'Failed to update password.' });
    } finally {
      setSavingPassword(false);
    }
  };

  const sourceLabel =
    geminiStatus?.source === 'saved'
      ? 'Saved in Studio (encrypted on server)'
      : geminiStatus?.source === 'env'
      ? 'Loaded from container environment'
      : 'Not configured';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-3xl p-6 md:p-7 shadow-2xl space-y-6 text-[var(--text-primary)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">Studio Settings</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Signed in as <span className="font-mono font-semibold text-[var(--text-secondary)]">{username}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Gemini API Key Section */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
              <Key className="w-4 h-4 text-[var(--accent-primary)]" />
              <span>Gemini API Key</span>
            </div>
            <span
              className={`text-[11px] font-mono font-semibold ${
                geminiStatus?.configured ? 'text-[var(--accent-success)]' : 'text-amber-400'
              }`}
            >
              {geminiStatus?.configured ? 'Active' : 'Required'}
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
            <div className="text-xs text-[var(--text-secondary)] font-medium">{sourceLabel}</div>
            {geminiStatus?.maskedKey ? (
              <div className="text-xs font-mono text-[var(--text-muted)]">{geminiStatus.maskedKey}</div>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">
                Enter your Gemini API key below so the server can generate radio shows. The key is stored encrypted on the server and never returned to the browser.
              </div>
            )}
          </div>

          {keyMessage && (
            <div
              className={`p-3 rounded-xl border flex items-start gap-2 text-xs ${
                keyMessage.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-red-500/10 border-red-500/30 text-red-400'
              }`}
            >
              {keyMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{keyMessage.text}</span>
            </div>
          )}

          <form onSubmit={handleSaveKey} className="space-y-3">
            <div className="relative">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder={geminiStatus?.configured ? 'Paste a new Gemini API key to replace...' : 'Paste Gemini API key (AIza...)'}
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-dim)]"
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

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={savingKey}
                className="px-4 py-2 rounded-xl bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-50 font-bold text-xs transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                {savingKey && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Gemini Key</span>
              </button>

              {geminiStatus?.hasSavedKey && (
                <button
                  type="button"
                  onClick={handleClearKey}
                  disabled={clearingKey}
                  className="px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-red-500/15 border border-[var(--border-subtle)] hover:border-red-500/30 text-[var(--text-secondary)] hover:text-red-400 font-semibold text-xs transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {clearingKey ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  <span>Remove Saved Key</span>
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Account & Password Section */}
        <section className="pt-5 border-t border-[var(--border-subtle)] space-y-3.5">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)]" />
            <span>Access & Security</span>
          </div>

          {envManaged ? (
            <p className="text-xs text-[var(--text-muted)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-xl p-3">
              Admin credentials are controlled by <span className="font-mono text-[var(--text-secondary)]">ADMIN_USER</span> and <span className="font-mono text-[var(--text-secondary)]">ADMIN_PASSWORD</span> environment variables in your Docker setup.
            </p>
          ) : (
            <form onSubmit={handleChangePassword} className="space-y-2.5">
              {passwordMessage && (
                <div
                  className={`p-3 rounded-xl border flex items-start gap-2 text-xs ${
                    passwordMessage.type === 'success'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                      : 'bg-red-500/10 border-red-500/30 text-red-400'
                  }`}
                >
                  {passwordMessage.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{passwordMessage.text}</span>
                </div>
              )}

              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Current password"
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-xs text-[var(--text-primary)] placeholder:text-[var(--text-dim)]"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="New password (min 8 chars)"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-xs text-[var(--text-primary)] placeholder:text-[var(--text-dim)]"
                />
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Confirm new password"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] focus:border-[var(--border-strong)] focus:outline-none text-xs text-[var(--text-primary)] placeholder:text-[var(--text-dim)]"
                />
              </div>
              <button
                type="submit"
                disabled={savingPassword}
                className="px-4 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold text-xs transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                {savingPassword ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                <span>Update Password</span>
              </button>
            </form>
          )}

          <div className="pt-3 flex justify-end">
            <button
              type="button"
              onClick={onSignOut}
              className="px-4 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-red-500/15 border border-[var(--border-subtle)] hover:border-red-500/30 text-[var(--text-secondary)] hover:text-red-400 font-semibold text-xs transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
