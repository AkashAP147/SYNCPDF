'use client';

import React, { useEffect, useState } from 'react';
import { Download, X, Smartphone } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIos(/iphone|ipad|ipod/.test(ua));

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const installedHandler = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', installedHandler);
    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', installedHandler);
    };
  }, []);

  const promptInstall = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
      setIsInstalled(true);
      return true;
    }
    return false;
  };

  return {
    canInstall: Boolean(deferredPrompt) && !isInstalled,
    isInstalled,
    isIos: isIos && !isInstalled,
    promptInstall,
  };
}

export function PwaInstallBanner() {
  const { canInstall, isIos, promptInstall } = usePwaInstall();
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || (!canInstall && !isIos)) return null;

  return (
    <div className="bg-indigo-600 text-white px-3 sm:px-4 py-2 text-xs flex items-center justify-between gap-2 shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <Smartphone className="h-4 w-4 shrink-0" />
        <span className="truncate">
          {canInstall
            ? 'Install SYNCPDF as an app for quick access & full-screen reading.'
            : 'Install SYNCPDF: tap Share and then "Add to Home Screen".'}
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {canInstall && (
          <button
            type="button"
            onClick={promptInstall}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-indigo-700 font-semibold hover:bg-indigo-50 transition cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Install App
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss install banner"
          className="p-1 rounded hover:bg-indigo-500 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
