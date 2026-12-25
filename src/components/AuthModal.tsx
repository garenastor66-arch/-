import React, { useState } from 'react';
import { Loader2, LogOut, X } from 'lucide-react';
import type { Lang, UserInfo } from '../types';
import { apiRequest, setAuthToken } from '../api';
import { signInWithGoogle, signOutFirebase } from '../firebase';
import { t } from '../i18n';

interface AuthModalProps {
  lang: Lang;
  user: UserInfo | null;
  onClose: () => void;
  onAuthChange: (user: UserInfo | null) => void;
}

export function AuthModal({ lang, user, onClose, onAuthChange }: AuthModalProps) {
  const dict = t(lang);
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload = mode === 'register' ? { name, email, password } : { email, password };
      const res = await apiRequest<{ user: UserInfo; token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAuthToken(res.token);
      onAuthChange(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      const fbUser = await signInWithGoogle();
      onAuthChange({
        id: fbUser.uid,
        name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Google User',
        email: fbUser.email || '',
        isGuest: false,
        createdAt: new Date().toISOString(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await Promise.allSettled([
        apiRequest('/api/auth/logout', { method: 'POST' }),
        signOutFirebase(),
      ]);
      setAuthToken(null);
      onAuthChange(null);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-[#1E2A4A] p-6 shadow-xl">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            {user && !user.isGuest ? dict.account : mode === 'register' ? dict.createAccount : dict.signIn}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#18223E]"
            aria-label={dict.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user && !user.isGuest ? (
          <div className="space-y-4">
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#121B33] border border-slate-200 dark:border-[#1E2A4A]">
              <p className="font-semibold text-slate-900 dark:text-white">{user.name}</p>
              <p className="text-sm text-slate-500 dark:text-slate-400" dir="ltr">
                {user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              disabled={busy}
              className="h-10 w-full inline-flex items-center justify-center gap-2 rounded-lg border border-rose-300 dark:border-rose-800/60 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-sm font-medium transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>{dict.signOut}</span>
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={busy}
              className="h-10 w-full mb-4 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-[#243256] bg-white dark:bg-[#121B33] hover:bg-slate-50 dark:hover:bg-[#1A2648] text-slate-900 dark:text-white text-sm font-medium transition-colors"
            >
              <span>{lang === 'ar' ? 'المتابعة بحساب Google (Firebase)' : 'Continue with Google (Firebase)'}</span>
            </button>

            {user?.isGuest && (
              <p className="text-xs text-slate-600 dark:text-slate-400 mb-4 leading-relaxed">
                {lang === 'ar'
                  ? 'أنت تعمل حالياً في مساحة محلية مؤقتة. عند إنشاء حساب الآن سيتم نقل جميع مشاريعك الحالية إليه تلقائياً.'
                  : 'You are using a local workspace session. Creating an account preserves all your current projects automatically.'}
              </p>
            )}
            <div className="flex items-center gap-1 p-1 mb-5 rounded-lg bg-slate-100 dark:bg-[#121B33]">
              <button
                type="button"
                onClick={() => { setMode('register'); setError(null); }}
                className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  mode === 'register'
                    ? 'bg-white dark:bg-[#1F2C52] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {dict.createAccount}
              </button>
              <button
                type="button"
                onClick={() => { setMode('login'); setError(null); }}
                className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#1F2C52] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {dict.signIn}
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'الاسم الكامل' : 'Full name'}
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-10 w-full rounded-lg bg-slate-50 dark:bg-[#090F20] border border-slate-300 dark:border-[#243256] px-3 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'البريد الإلكتروني' : 'Email address'}
                </label>
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-10 w-full rounded-lg bg-slate-50 dark:bg-[#090F20] border border-slate-300 dark:border-[#243256] px-3 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'كلمة المرور (8 أحرف فأكثر)' : 'Password (8+ characters)'}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 w-full rounded-lg bg-slate-50 dark:bg-[#090F20] border border-slate-300 dark:border-[#243256] px-3 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                />
              </div>

              {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

              <button
                type="submit"
                disabled={busy}
                className="h-10 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{mode === 'register' ? dict.createAccount : dict.signIn}</span>
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
