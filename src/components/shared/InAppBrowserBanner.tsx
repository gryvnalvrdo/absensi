'use client';

import { useMemo, useState } from 'react';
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
  const [dismissed, setDismissed] = useState(false);

  const isInApp = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent.toLowerCase();
    return IN_APP_PATTERNS.some((pattern) => ua.includes(pattern));
  }, []);

  if (!isInApp || dismissed) {
    return null;
  }

  return (
    <div
      role="alert"
      className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-amber-950"
    >
      <div className="mx-auto flex max-w-xl items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <p className="flex-1 text-xs leading-relaxed sm:text-sm">
          Anda membuka halaman ini dari browser dalam aplikasi (WhatsApp /
          Instagram / LINE). Agar kamera &amp; GPS berjalan lancar, ketuk menu{' '}
          <span className="font-semibold">titik tiga (⋮)</span> lalu pilih{' '}
          <span className="font-semibold">&ldquo;Buka di Chrome / Safari&rdquo;</span>.
        </p>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Tutup peringatan browser"
          className="rounded-md p-1 text-amber-700 hover:bg-amber-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
