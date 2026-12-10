'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CameraOff,
  MapPinOff,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SegmentedTabs } from '@/components/ui/segmented-tabs';

export type PermissionGuideKind =
  | 'gps_denied'
  | 'gps_unavailable'
  | 'camera_denied'
  | 'camera_unavailable';

type GuidePlatform = 'android' | 'ios' | 'desktop';

interface PermissionGuideCardProps {
  kind: PermissionGuideKind;
  message?: string | null;
  onRetry: () => void;
}

function StepList({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="space-y-2.5 rounded-xl border border-zinc-200/80 bg-white p-3.5">
      {steps.map((step, index) => (
        <li
          key={index}
          className="flex items-start gap-2.5 text-xs leading-relaxed text-zinc-700"
        >
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-semibold tabular-nums text-zinc-700">
            {index + 1}
          </span>
          <div className="min-w-0 flex-1">{step}</div>
        </li>
      ))}
    </ol>
  );
}

export function PermissionGuideCard({
  kind,
  message,
  onRetry,
}: PermissionGuideCardProps) {
  const [platform, setPlatform] = useState<GuidePlatform>('desktop');

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const ua = navigator.userAgent;
    const isIos =
      /iPad|iPhone|iPod/.test(ua) ||
      (ua.includes('Mac') && navigator.maxTouchPoints > 1);
    const detected = isIos ? 'ios' : /Android/i.test(ua) ? 'android' : 'desktop';
    const timer = window.setTimeout(() => setPlatform(detected), 0);
    return () => window.clearTimeout(timer);
  }, []);

  if (kind === 'gps_denied' || kind === 'camera_denied') {
    const isGps = kind === 'gps_denied';
    const Icon = isGps ? MapPinOff : ShieldAlert;
    const title = isGps
      ? 'Izin Lokasi Diblokir'
      : 'Izin Kamera Belum Aktif';
    const subtitle = isGps
      ? 'Absensi membutuhkan GPS aktif untuk memverifikasi area kantor.'
      : 'Absensi hanya menerima foto kamera langsung (tidak bisa dari galeri).';
    const ctaLabel = isGps ? 'Cek Ulang Lokasi' : 'Aktifkan Ulang Kamera';

    const mobileSteps: ReactNode[] = isGps
      ? platform === 'android'
        ? [
            <>
              Ketuk ikon <strong className="text-zinc-950">setelan / gembok</strong>{' '}
              di sebelah kiri alamat web.
            </>,
            <>
              Pilih <strong className="text-zinc-950">Izin</strong> →{' '}
              <strong className="text-zinc-950">Lokasi</strong>, lalu ubah ke{' '}
              <strong className="text-zinc-950">Izinkan</strong>.
            </>,
            <>
              Kembali ke halaman ini lalu ketuk{' '}
              <strong className="text-zinc-950">Cek Ulang Lokasi</strong>.
            </>,
          ]
        : [
            <>
              Buka <strong className="text-zinc-950">Pengaturan HP</strong> →{' '}
              <strong className="text-zinc-950">Privasi &amp; Keamanan</strong> →{' '}
              <strong className="text-zinc-950">Layanan Lokasi</strong>.
            </>,
            <>
              Pilih <strong className="text-zinc-950">Situs Web Safari</strong>,
              lalu pilih{' '}
              <strong className="text-zinc-950">Saat Menggunakan Aplikasi</strong>.
            </>,
            <>
              Kembali ke Safari lalu ketuk{' '}
              <strong className="text-zinc-950">Cek Ulang Lokasi</strong>.
            </>,
          ]
      : platform === 'android'
        ? [
            <>
              Ketuk ikon <strong className="text-zinc-950">setelan / gembok</strong>{' '}
              di bilah alamat Chrome.
            </>,
            <>
              Pilih <strong className="text-zinc-950">Izin</strong> →{' '}
              <strong className="text-zinc-950">Kamera</strong>, lalu pilih{' '}
              <strong className="text-zinc-950">Izinkan</strong>.
            </>,
            <>
              Ketuk <strong className="text-zinc-950">Aktifkan Ulang Kamera</strong>{' '}
              di bawah ini.
            </>,
          ]
        : [
            <>
              Ketuk ikon <strong className="text-zinc-950">AA / Pengaturan</strong>{' '}
              di bilah alamat Safari.
            </>,
            <>
              Pilih{' '}
              <strong className="text-zinc-950">Pengaturan Situs Web</strong> →{' '}
              <strong className="text-zinc-950">Kamera</strong> →{' '}
              <strong className="text-zinc-950">Izinkan</strong>.
            </>,
            <>
              Ketuk <strong className="text-zinc-950">Aktifkan Ulang Kamera</strong>{' '}
              di bawah ini.
            </>,
          ];

    const steps = platform === 'desktop'
      ? [
          'Buka izin situs melalui ikon di sebelah kiri alamat web atau pengaturan situs di browser.',
          `Izinkan akses ${isGps ? 'lokasi' : 'kamera'} untuk situs ini. Jika masih diblokir, periksa izin browser di pengaturan privasi komputer.`,
          `Kembali ke halaman ini, lalu klik “${ctaLabel}”.`,
        ]
      : mobileSteps;

    return (
      <div
        role="alert"
        aria-live="polite"
        className="space-y-3.5 rounded-2xl border border-red-200/90 bg-red-50/70 p-4 text-zinc-950 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm leading-snug font-semibold text-balance text-red-950">
              {title}
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-red-900/90">
              {subtitle}
            </p>
          </div>
        </div>

        <SegmentedTabs<GuidePlatform>
          ariaLabel="Pilih panduan browser perangkat"
          className="grid-cols-3"
          size="sm"
          fullWidth
          value={platform}
          onChange={setPlatform}
          items={[
            { value: 'android', label: 'Android (Chrome)', shortLabel: 'Android' },
            { value: 'ios', label: 'iPhone (Safari)', shortLabel: 'iPhone' },
            { value: 'desktop', label: 'Komputer' },
          ]}
        />

        <StepList steps={steps} />

        <Button
          type="button"
          onClick={onRetry}
          className="min-h-12 w-full rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700"
        >
          <RefreshCw className="mr-2 h-4 w-4" />
          {ctaLabel}
        </Button>
      </div>
    );
  }

  const isGpsUnavailable = kind === 'gps_unavailable';
  const UnavailableIcon = isGpsUnavailable ? AlertTriangle : CameraOff;
  const title = isGpsUnavailable
    ? 'Lokasi Tidak Dapat Ditemukan'
    : 'Kamera Tidak Dapat Dibuka';
  const defaultBody = isGpsUnavailable
    ? 'Lokasi perangkat belum terbaca. Pastikan layanan lokasi aktif lalu coba lagi.'
    : 'Kamera sedang digunakan aplikasi lain atau tidak merespons. Tutup aplikasi lain lalu coba lagi.';
  const tips: ReactNode[] = isGpsUnavailable
    ? platform === 'desktop'
      ? [
          'Aktifkan layanan lokasi di pengaturan privasi komputer dan izinkan browser menggunakannya.',
          'Periksa izin lokasi untuk situs ini, lalu klik Coba Lagi.',
        ]
      : [
        <>
          Pastikan tombol <strong className="text-zinc-950">Lokasi / GPS</strong>{' '}
          di pengaturan cepat HP menyala.
        </>,
        <>
          Aktifkan <strong className="text-zinc-950">Akurasi Lokasi Tinggi</strong>{' '}
          lalu geser sedikit ke dekat jendela atau area terbuka.
        </>,
      ]
    : [
        <>
          Tutup aplikasi lain yang memakai kamera (WhatsApp Video, Kamera,
          Instagram).
        </>,
        <>
          Jika masih gagal, muat ulang halaman lalu izinkan akses kamera.
        </>,
      ];

  return (
    <div
      role="alert"
      aria-live="polite"
      className="space-y-3.5 rounded-2xl border border-amber-200/90 bg-amber-50/70 p-4 text-zinc-950 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
          <UnavailableIcon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm leading-snug font-semibold text-balance text-amber-950">
            {title}
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-amber-900">
            {message ?? defaultBody}
          </p>
        </div>
      </div>

      <StepList steps={tips} />

      <Button
        type="button"
        variant="outline"
        onClick={onRetry}
        className="min-h-12 w-full rounded-xl border-amber-300 bg-white text-sm font-semibold text-amber-950 hover:bg-amber-100"
      >
        <RefreshCw className="mr-2 h-4 w-4" />
        {isGpsUnavailable ? 'Coba Lagi' : 'Coba Ulang Kamera'}
      </Button>
    </div>
  );
}
