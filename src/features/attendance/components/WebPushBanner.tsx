'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, Loader2, Share, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface WebPushBannerProps {
  vapidPublicKey?: string | null;
  employeeId?: string | null;
  employeeName?: string | null;
  deviceHash?: string | null;
  syncTrigger?: number;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function WebPushBanner({
  vapidPublicKey,
  employeeId,
  employeeName,
  deviceHash,
  syncTrigger = 0,
}: WebPushBannerProps) {
  const [supported, setSupported] = useState(false);
  const [isIosSafariTip, setIsIosSafariTip] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [dismissedBlocked, setDismissedBlocked] = useState(false);

  const syncSubscriptionToServer = useCallback(
    async (
      sub: PushSubscription,
      empId?: string | null,
      empName?: string | null,
      devHash?: string | null
    ) => {
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: {
            endpoint: json.endpoint,
            keys: {
              p256dh: json.keys.p256dh,
              auth: json.keys.auth,
            },
          },
          employeeId: empId ?? null,
          employeeName: empName ?? null,
          deviceHash: devHash ?? null,
        }),
      });
    },
    []
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (typeof window === 'undefined') return;
      const ua = window.navigator.userAgent;
      const isIos =
        /iPad|iPhone|iPod/.test(ua) ||
        (ua.includes('Mac') && 'ontouchend' in document);
      const isStandalone =
        window.matchMedia?.('(display-mode: standalone)').matches ||
        ('standalone' in window.navigator &&
          Boolean((window.navigator as { standalone?: boolean }).standalone));

      if (isIos && !isStandalone) {
        setIsIosSafariTip(true);
        return;
      }

      const canPush =
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window;
      if (!canPush) return;

      setSupported(true);
      setPermission(Notification.permission);
      if (window.sessionStorage.getItem('absensi_push_blocked_dismissed') === '1') {
        setDismissedBlocked(true);
      }

      void navigator.serviceWorker.getRegistration('/sw.js').then(async (reg) => {
        if (!reg) return;
        const existing = await reg.pushManager.getSubscription();
        if (existing) {
          setSubscribed(true);
          void syncSubscriptionToServer(
            existing,
            employeeId,
            employeeName,
            deviceHash
          );
        }
      });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [deviceHash, employeeId, employeeName, syncSubscriptionToServer, syncTrigger]);

  if (!vapidPublicKey) return null;

  if (isIosSafariTip) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-zinc-200/80 bg-white px-3.5 py-2.5 text-xs text-zinc-600">
        <Share className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
        <span>
          iPhone: ketuk <strong>Bagikan → Tambah ke Layar Utama</strong> untuk
          mengaktifkan pengingat absen.
        </span>
      </div>
    );
  }

  if (!supported) return null;

  if (permission === 'denied') {
    if (dismissedBlocked) return null;
    return (
      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-950">
        <BellOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-semibold">Pengingat absen belum aktif</p>
          <p className="leading-relaxed text-amber-900">
            Izin notifikasi masih diblokir browser. Jika ingin pengingat jam
            masuk dan pulang, buka setelan situs di bilah alamat lalu izinkan{' '}
            <strong>Notifikasi</strong>.
          </p>
        </div>
        <button
          type="button"
          aria-label="Tutup info pengingat diblokir"
          onClick={() => {
            setDismissedBlocked(true);
            try {
              window.sessionStorage.setItem(
                'absensi_push_blocked_dismissed',
                '1'
              );
            } catch {
              // Abaikan error penyimpanan sesi
            }
          }}
          className="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg text-amber-800 hover:bg-amber-100 hover:text-amber-950"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const handleEnable = async () => {
    setBusy(true);
    setStatusError(null);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        setStatusError(
          'Izin notifikasi belum diizinkan. Aktifkan notifikasi browser agar pengingat berjalan.'
        );
        return;
      }

      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      await syncSubscriptionToServer(
        subscription,
        employeeId,
        employeeName,
        deviceHash
      );
      setSubscribed(true);
    } catch {
      setStatusError(
        'Browser ini belum mengizinkan layanan notifikasi (mis. mode penyamaran/Incognito). Gunakan Chrome atau Safari biasa.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    setStatusError(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint }),
        });
      }
      setSubscribed(false);
    } catch {
      setStatusError('Gagal menonaktifkan pengingat.');
    } finally {
      setBusy(false);
    }
  };

  if (subscribed) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-900">
        <span className="flex items-center gap-1.5 font-medium">
          <BellRing className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          Pengingat absen pagi &amp; pulang aktif
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleDisable()}
          className="inline-flex min-h-9 items-center gap-1 px-2 text-xs font-medium text-emerald-800 hover:text-emerald-950 hover:underline disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <BellOff className="h-3 w-3" />}
          Matikan
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200/80 bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700">
          <Bell className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold leading-snug text-zinc-900">
            Pengingat Absen Otomatis
          </p>
          <p className="text-xs leading-snug text-zinc-600">
            {statusError ?? 'Pengingat jadwal masuk & pulang di perangkat ini'}
          </p>
        </div>
      </div>

      <Button
        type="button"
        size="sm"
        disabled={busy}
        onClick={() => void handleEnable()}
        className="min-h-10 shrink-0 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-zinc-800"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Aktifkan'}
      </Button>
    </div>
  );
}
