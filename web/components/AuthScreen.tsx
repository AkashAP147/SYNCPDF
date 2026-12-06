'use client';

import React from 'react';
import { FileText, Cloud, Smartphone, Layers, AlertTriangle } from 'lucide-react';

interface AuthScreenProps {
  configured: boolean;
  authError: string | null;
  onSignIn: () => void;
}

export function AuthScreen({ configured, authError, onSignIn }: AuthScreenProps) {
  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col justify-center items-center px-4 py-12">
      <div className="max-w-lg w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl p-8 space-y-8">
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

        <div className="space-y-3 text-sm text-zinc-600 dark:text-zinc-300">
          <div className="flex items-start gap-3">
            <Layers className="h-5 w-5 text-indigo-500 shrink-0 mt-0.5" />
            <p>
              Open multiple Google Drive PDFs in browser-style tabs with instant
              switching and persistent workspace state.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <Smartphone className="h-5 w-5 text-indigo-500 shrink-0 mt-0.5" />
            <p>
              Continue reading seamlessly on Android with synchronized tabs,
              last-read page, bookmarks, and annotations.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <Cloud className="h-5 w-5 text-indigo-500 shrink-0 mt-0.5" />
            <p>
              Your PDFs stay in your personal Google Drive — SYNCPDF never
              duplicates or moves your original files.
            </p>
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
                Firebase project credentials. See{' '}
                <code className="font-mono">docs/SETUP.md</code>.
              </p>
            </div>
          </div>
        )}

        {authError && (
          <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
            {authError}
          </div>
        )}

        <button
          type="button"
          disabled={!configured}
          onClick={onSignIn}
          className="w-full flex items-center justify-center gap-3 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 font-medium py-3 px-4 hover:opacity-90 transition disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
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
  );
}
