'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

const IN_APP_PATTERNS = [
  'whatsapp',
  'instagram',
  'fban',
  'fbav',
  'line/',
  'tiktok',
  'bytedancewebview',
  'micromessenger',
];

export function InAppBrowserBanner() {
  const [isInApp, setIsInApp] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const ua = navigator.userAgent.toLowerCase();
    if (IN_APP_PATTERNS.some((pattern) => ua.includes(pattern))) {
      const timer = window.setTimeout(() => {
        setIsInApp(true);
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  if (!isInApp || dismissed) {
    return null;
  }

  return (
    <div
      role="alert"
      className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-amber-950"
    >
      <div className="mx-auto flex max-w-md items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <p className="min-w-0 flex-1 text-xs leading-relaxed sm:text-sm">
          Anda membuka halaman ini dari browser dalam aplikasi (WhatsApp /
          Instagram / LINE). Agar kamera &amp; GPS berjalan lancar, ketuk menu{' '}
          <span className="font-semibold">titik tiga (⋮)</span> lalu pilih{' '}
          <span className="font-semibold">
            &ldquo;Buka di Chrome / Safari&rdquo;
          </span>
          .
        </p>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Tutup peringatan browser"
          className="flex size-10 shrink-0 items-center justify-center rounded-lg text-amber-700 hover:bg-amber-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
