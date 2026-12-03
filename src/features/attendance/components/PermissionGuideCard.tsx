'use client';

import {
  AlertTriangle,
  CameraOff,
  MapPinOff,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export type PermissionGuideKind =
  | 'gps_denied'
  | 'gps_unavailable'
  | 'camera_denied'
  | 'camera_unavailable';

interface PermissionGuideCardProps {
  kind: PermissionGuideKind;
  message?: string | null;
  onRetry: () => void;
}

export function PermissionGuideCard({
  kind,
  message,
  onRetry,
}: PermissionGuideCardProps) {
  if (kind === 'gps_denied') {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-950">
        <div className="flex items-start gap-3">
          <MapPinOff className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div className="space-y-2 text-sm">
            <p className="font-semibold">
              Akses lokasi ditolak. Absensi wajib menyalakan lokasi.
            </p>
            <div className="space-y-1 rounded-lg bg-white/80 p-3 text-xs leading-relaxed text-red-900">
              <p>
                <span className="font-semibold">Chrome Android:</span> Ketuk
                ikon setelan / gembok di bilah alamat → <span className="font-semibold">Izin</span> →{' '}
                <span className="font-semibold">Lokasi</span> → pilih{' '}
                <span className="font-semibold">Izinkan</span>.
              </p>
              <p>
                <span className="font-semibold">Safari iOS:</span> Buka{' '}
                <span className="font-semibold">Pengaturan HP</span> →{' '}
                <span className="font-semibold">Privasi &amp; Keamanan</span> →{' '}
                <span className="font-semibold">Layanan Lokasi</span> →{' '}
                <span className="font-semibold">Situs Web Safari</span> →{' '}
                <span className="font-semibold">Saat Menggunakan Aplikasi</span>.
              </p>
            </div>
            <Button
              type="button"
              onClick={onRetry}
              className="min-h-11 w-full bg-red-600 text-white hover:bg-red-700"
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Cek Ulang Lokasi
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'gps_unavailable') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="space-y-2 text-sm">
            <p className="font-semibold">Lokasi Tidak Dapat Ditemukan</p>
            <p className="text-xs leading-relaxed text-amber-900">
              {message ??
                'Lokasi tidak dapat ditemukan. Pastikan GPS di HP Anda menyala dan coba pindah ke area yang lebih terbuka.'}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={onRetry}
              className="min-h-11 w-full border-amber-300 bg-white text-amber-950 hover:bg-amber-100"
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Coba Lagi
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'camera_denied') {
    return (
      <div className="flex flex-col justify-center rounded-xl border border-red-200 bg-red-50 p-4 text-red-950">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div className="space-y-2 text-sm">
            <p className="font-semibold">
              Akses kamera belum diizinkan.
            </p>
            <p className="text-xs leading-relaxed text-red-900">
              Absensi hanya bisa dilakukan dengan kamera live (tidak bisa
              upload foto dari galeri).
            </p>
            <div className="space-y-1 rounded-lg bg-white/80 p-3 text-xs leading-relaxed text-red-900">
              <p>
                <span className="font-semibold">Chrome Android:</span> Ketuk
                ikon gembok/setelan di sebelah alamat web →{' '}
                <span className="font-semibold">Izin</span> →{' '}
                <span className="font-semibold">Kamera</span> →{' '}
                <span className="font-semibold">Izinkan</span>.
              </p>
              <p>
                <span className="font-semibold">Safari iOS:</span> Ketuk{' '}
                <span className="font-semibold">AA</span> / ikon pengaturan di
                bilah alamat → <span className="font-semibold">Pengaturan Situs Web</span>{' '}
                → <span className="font-semibold">Kamera</span> →{' '}
                <span className="font-semibold">Izinkan</span>.
              </p>
            </div>
            <Button
              type="button"
              onClick={onRetry}
              className="min-h-11 w-full bg-red-600 text-white hover:bg-red-700"
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Aktifkan Ulang Kamera
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col justify-center rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
      <div className="flex items-start gap-3">
        <CameraOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="space-y-2 text-sm">
          <p className="font-semibold">Kamera Tidak Dapat Dibuka</p>
          <p className="text-xs leading-relaxed text-amber-900">
            {message ??
              'Kamera tidak dapat dibuka atau sedang digunakan aplikasi lain. Tutup aplikasi kamera lain lalu coba lagi.'}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={onRetry}
            className="min-h-11 w-full border-amber-300 bg-white text-amber-950 hover:bg-amber-100"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Coba Ulang Kamera
          </Button>
        </div>
      </div>
    </div>
  );
}
