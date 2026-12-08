'use client';

import React, { useState } from 'react';
import {
  FileText,
  Cloud,
  Smartphone,
  Layers,
  AlertTriangle,
  Mail,
  Lock,
  User as UserIcon,
  Loader2,
} from 'lucide-react';
import { PwaInstallBanner } from './PwaInstallBanner';

interface AuthScreenProps {
  configured: boolean;
  authError: string | null;
  onSignInGoogle: () => void;
  onSignInEmail: (email: string, password: string) => Promise<void>;
  onSignUpEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<void>;
  onResetPassword: (email: string) => Promise<boolean>;
}

export function AuthScreen({
  configured,
  authError,
  onSignInGoogle,
  onSignInEmail,
  onSignUpEmail,
  onResetPassword,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    setResetSent(false);
    try {
      if (mode === 'signin') {
        await onSignInEmail(email, password);
      } else {
        await onSignUpEmail(email, password, name);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) return;
    setResetSent(false);
    const ok = await onResetPassword(email);
    if (ok) setResetSent(true);
  };

  return (
    <div className="min-h-dvh bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col">
      <PwaInstallBanner />
      <div className="flex-1 flex flex-col justify-center items-center px-4 py-8 sm:py-10">
      <div className="max-w-md w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <FileText className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">SYNCPDF</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Cross-device cloud PDF workspace
            </p>
          </div>
        </div>

        <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-300">
          <div className="flex items-center gap-2.5">
            <Layers className="h-4 w-4 text-indigo-500 shrink-0" />
            <span>Multi-tab PDF workspace synced across desktop &amp; Android</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-4 w-4 text-indigo-500 shrink-0" />
            <span>Resume from your exact page, bookmarks &amp; notes</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Cloud className="h-4 w-4 text-indigo-500 shrink-0" />
            <span>Connect Google Drive anytime without switching browser profiles</span>
          </div>
        </div>

        {!configured && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200 flex gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1">
              <p className="font-medium">Firebase configuration required</p>
              <p>
                Copy <code className="font-mono">web/.env.example</code> to{' '}
                <code className="font-mono">web/.env.local</code> and add your
                Firebase project credentials.
              </p>
            </div>
          </div>
        )}

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setResetSent(false);
            }}
            className={`py-2 rounded-lg transition cursor-pointer ${
              mode === 'signin'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setResetSent(false);
            }}
            className={`py-2 rounded-lg transition cursor-pointer ${
              mode === 'signup'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            Create Account
          </button>
        </div>

        {authError && (
          <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300 space-y-2">
            <p>{authError.replace('EMAIL_EXISTS: ', '')}</p>
            {authError.startsWith('EMAIL_EXISTS:') && email.trim() && (
              <button
                type="button"
                onClick={handleForgotPassword}
                className="inline-flex items-center px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-medium hover:bg-indigo-500 transition cursor-pointer"
              >
                Send Set-Password Email to {email.trim()}
              </button>
            )}
          </div>
        )}

        {resetSent && (
          <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700 dark:text-emerald-300">
            Password reset email sent to {email}.
          </div>
        )}

        {/* Email & Password Form */}
        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'signup' && (
            <div className="relative">
              <UserIcon className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full name (optional)"
                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:border-indigo-500 focus:outline-hidden"
              />
            </div>
          )}

          <div className="relative">
            <Mail className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:border-indigo-500 focus:outline-hidden"
            />
          </div>

          <div className="relative">
            <Lock className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password (min 6 characters)"
              className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:border-indigo-500 focus:outline-hidden"
            />
          </div>

          {mode === 'signin' && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleForgotPassword}
                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Forgot password?
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={!configured || submitting}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 text-white font-medium py-2.5 px-4 hover:bg-indigo-500 transition disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed text-sm"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'signin' ? 'Sign In with Email' : 'Create SYNCPDF Account'}
          </button>
        </form>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-zinc-200 dark:border-zinc-800" />
          <span className="mx-3 text-xs text-zinc-400">or</span>
          <div className="flex-grow border-t border-zinc-200 dark:border-zinc-800" />
        </div>

        <button
          type="button"
          disabled={!configured}
          onClick={onSignInGoogle}
          className="w-full flex items-center justify-center gap-3 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 font-medium py-2.5 px-4 hover:opacity-90 transition disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed text-sm"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          Sign in with Google &amp; Connect Drive
        </button>
      </div>
      </div>
    </div>
  );
}
