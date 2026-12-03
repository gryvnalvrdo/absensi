'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PermissionGuideCard } from '@/features/attendance/components/PermissionGuideCard';
import type { GeolocationResult } from '@/features/attendance/hooks/useGeolocation';

interface GpsStatusBannerProps {
  geo: GeolocationResult;
  officeName: string;
  radiusMeters: number;
}

export function GpsStatusBanner({
  geo,
  officeName,
  radiusMeters,
}: GpsStatusBannerProps) {
  if (geo.state === 'permission_denied') {
    return (
      <PermissionGuideCard
        kind="gps_denied"
        message={geo.errorMessage}
        onRetry={geo.refreshLocation}
      />
    );
  }

  if (
    geo.state === 'unavailable' ||
    geo.state === 'timeout' ||
    geo.state === 'unsupported'
  ) {
    return (
      <PermissionGuideCard
        kind="gps_unavailable"
        message={geo.errorMessage}
        onRetry={geo.refreshLocation}
      />
    );
  }

  if (geo.state === 'idle' || geo.state === 'loading') {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-3.5 text-indigo-950">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600" />
          <span>Mendeteksi lokasi GPS Anda saat ini...</span>
        </div>
      </div>
    );
  }

  const distance = geo.distanceMeters ?? 0;
  const accuracy = geo.accuracy !== null ? Math.round(geo.accuracy) : null;

  if (!geo.isWithinRadius) {
    return (
      <div className="space-y-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-red-950">
        <div className="flex items-start gap-2.5">
          <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div className="text-sm">
            <p className="font-semibold">
              Anda berada di luar area absensi ({officeName})
            </p>
            <p className="mt-0.5 text-xs text-red-900">
              Jarak Anda saat ini{' '}
              <span className="font-bold">{distance}m</span> dari batas maksimal{' '}
              <span className="font-bold">{radiusMeters}m</span>
              {accuracy !== null ? ` (akurasi GPS ±${accuracy}m)` : ''}. Mohon
              mendekat ke lokasi terlebih dahulu.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={geo.refreshLocation}
          className="min-h-10 w-full border-red-300 bg-white text-red-900 hover:bg-red-100"
        >
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Cek Ulang Lokasi
        </Button>
      </div>
    );
  }

  if (geo.isLowAccuracy) {
    return (
      <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-sm">
            <p className="font-semibold">
              Dalam radius ({distance}m), namun sinyal GPS kurang akurat
            </p>
            <p className="mt-0.5 text-xs text-amber-900">
              Akurasi GPS saat ini ±{accuracy ?? 0}m. Tunggu beberapa detik atau
              geser sedikit ke area terbuka agar lokasi lebih tepat.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={geo.refreshLocation}
          className="min-h-10 w-full border-amber-300 bg-white text-amber-950 hover:bg-amber-100"
        >
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Perbarui Sinyal GPS
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-950">
      <div className="flex items-start gap-2.5">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
        <div className="text-sm">
          <p className="font-semibold">
            Lokasi Valid — Dalam Radius ({officeName})
          </p>
          <p className="text-xs text-emerald-800">
            Jarak {distance}m dari titik lokasi (batas {radiusMeters}m
            {accuracy !== null ? `, akurasi ±${accuracy}m` : ''})
          </p>
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={geo.refreshLocation}
        title="Perbarui lokasi"
        aria-label="Perbarui lokasi"
        className="shrink-0 text-emerald-700 hover:bg-emerald-100"
      >
        <RefreshCw className="h-4 w-4" />
      </Button>
    </div>
  );
}
