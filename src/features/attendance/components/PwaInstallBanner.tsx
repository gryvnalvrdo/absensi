'use client';

import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

const DISMISS_KEY = 'absensi:pwa_banner_dismissed_at';
const DISMISS_TTL_MS = 14 * 86_400_000;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaInstallBanner() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (typeof window === 'undefined') return;

      const isStandalone =
        window.matchMedia?.('(display-mode: standalone)').matches ||
        ('standalone' in window.navigator &&
          Boolean((window.navigator as { standalone?: boolean }).standalone));
      if (isStandalone) return;

      const rawDismissedAt = window.localStorage.getItem(DISMISS_KEY);
      const dismissedMs = rawDismissedAt ? Number(rawDismissedAt) : 0;
      if (
        Number.isFinite(dismissedMs) &&
        dismissedMs > 0 &&
        Date.now() - dismissedMs < DISMISS_TTL_MS
      ) {
        return;
      }

      const ua = window.navigator.userAgent;
      const isIos =
        /iPad|iPhone|iPod/.test(ua) ||
        (ua.includes('Mac') && 'ontouchend' in document);
      if (isIos) {
        setIsIosSafari(true);
        setDismissed(false);
        return;
      }

      setDismissed(false);
    }, 0);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const res = await deferredPrompt.userChoice;
    if (res.outcome === 'accepted') {
      setDismissed(true);
    }
    setDeferredPrompt(null);
  };

  if (dismissed || (!deferredPrompt && !isIosSafari)) {
    return null;
  }

  return (
    <div className="flex items-center justify-between gap-2.5 rounded-xl border border-zinc-200/80 bg-white px-3.5 py-2.5 text-xs shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
      {isIosSafari ? (
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs leading-snug text-zinc-600">
          <Share className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
          <span className="min-w-0 flex-1">
            Pasang di HP: ketuk <strong>Bagikan → Tambah ke Layar Utama</strong>
          </span>
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700">
            <Download className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold leading-snug text-zinc-900">
              Pasang di Layar Utama
            </p>
            <p className="text-xs leading-snug text-zinc-600">
              Buka absensi 1 ketukan tanpa buka browser
            </p>
          </div>
        </div>
      )}

      <div className="flex shrink-0 items-center gap-1">
        {deferredPrompt && (
          <Button
            type="button"
            size="sm"
            onClick={() => void handleInstall()}
            className="min-h-10 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-zinc-800"
          >
            Pasang
          </Button>
        )}
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Tutup pengingat pasang aplikasi"
          className="flex size-10 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
