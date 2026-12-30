'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Loader2,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PermissionGuideCard } from '@/features/attendance/components/PermissionGuideCard';
import type { GeolocationResult } from '@/features/attendance/hooks/useGeolocation';
import type { LocationVerificationResult } from '@/types/attendance';

interface GpsStatusBannerProps {
  geo: GeolocationResult;
  locationVerification?: LocationVerificationResult | null;
  verifyingLocation?: boolean;
  verifyError?: string | null;
  requiresLocationVerification?: boolean;
  isExemptEmployee?: boolean;
  onRefresh?: () => void;
}

export function GpsStatusBanner({
  geo,
  locationVerification,
  verifyingLocation = false,
  verifyError = null,
  requiresLocationVerification = true,
  isExemptEmployee = false,
  onRefresh,
}: GpsStatusBannerProps) {
  const [showCoords, setShowCoords] = useState(false);
  const handleRefresh = onRefresh ?? geo.refreshLocation;

  if (geo.state === 'permission_denied') {
    return (
      <PermissionGuideCard
        kind="gps_denied"
        message={geo.errorMessage}
        onRetry={handleRefresh}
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
        onRetry={handleRefresh}
      />
    );
  }

  if (
    geo.state === 'idle' ||
    geo.state === 'loading' ||
    (verifyingLocation && !locationVerification)
  ) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200/90 bg-amber-50/70 px-3.5 py-3 text-amber-950 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
        <div className="flex min-w-0 flex-1 items-start gap-2.5 text-xs">
          <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-amber-700" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Memverifikasi lokasi area kantor...</p>
            <p className="mt-0.5 leading-relaxed text-amber-900">
              Form absensi otomatis terbuka jika Anda berada di dalam radius
              kantor.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          className="min-h-10 shrink-0 rounded-xl border-amber-300 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-100"
        >
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Cek
        </Button>
      </div>
    );
  }

  if (
    verifyError ||
    (requiresLocationVerification && !verifyingLocation && !locationVerification)
  ) {
    return (
      <div
        role="alert"
        className="space-y-3 rounded-2xl border border-amber-200/90 bg-amber-50/70 p-4 text-amber-950 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm leading-snug font-semibold text-balance text-amber-950">
              Gagal Memverifikasi Lokasi Kantor
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-amber-900">
              {verifyError ??
                'Koneksi ke server terganggu saat mengecek radius kantor. Silakan coba lagi.'}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={handleRefresh}
          className="min-h-11 w-full rounded-xl border-amber-300 bg-white text-xs font-semibold text-amber-950 hover:bg-amber-100"
        >
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Cek Ulang Lokasi
        </Button>
      </div>
    );
  }

  const accuracy = geo.accuracy !== null ? Math.round(geo.accuracy) : null;
  const distText =
    locationVerification && locationVerification.distanceMeters !== null
      ? locationVerification.distanceMeters >= 1000
        ? `${(locationVerification.distanceMeters / 1000).toFixed(1)} km`
        : `${locationVerification.distanceMeters} m`
      : null;

  const effectiveExempt =
    isExemptEmployee || Boolean(locationVerification?.exempt);

  if (
    locationVerification &&
    !locationVerification.allowed &&
    !effectiveExempt
  ) {
    return (
      <div
        role="alert"
        className="space-y-3.5 rounded-2xl border border-red-200/90 bg-red-50/70 p-4 text-red-950 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1 text-xs">
            <h3 className="text-sm leading-snug font-semibold text-balance text-red-950">
              Anda Berada di Luar Radius Lokasi
            </h3>
            <p className="font-medium leading-relaxed text-red-900">
              {locationVerification.nearestOfficeName && distText
                ? `Jarak ${distText} dari ${locationVerification.nearestOfficeName}${
                    locationVerification.radiusMeters
                      ? ` (batas radius ${locationVerification.radiusMeters} m)`
                      : ''
                  }`
                : locationVerification.reason ??
                  'Lokasi Anda saat ini berada di luar area kantor.'}
            </p>
            {locationVerification.reason &&
              locationVerification.nearestOfficeName &&
              distText && (
                <p className="text-xs leading-relaxed text-red-800">
                  {locationVerification.reason}
                </p>
              )}
            <p className="text-xs leading-relaxed text-red-800">
              {locationVerification.hasExemptLookup
                ? 'Pemilihan nama reguler disembunyikan sampai Anda berada di dalam radius kantor. Karyawan dengan izin Bebas Lokasi dapat mencari namanya di bawah.'
                : 'Pemilihan nama dan kamera disembunyikan sampai Anda berada di dalam radius lokasi kantor.'}
            </p>
            {accuracy !== null && (
              <p className="text-xs font-medium tabular-nums text-red-800">
                Akurasi GPS ±{accuracy}m
              </p>
            )}
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={handleRefresh}
          className="min-h-12 w-full rounded-xl border-red-200 bg-white text-sm font-semibold text-red-900 hover:bg-red-100"
        >
          <RefreshCw className="mr-1.5 h-4 w-4" />
          Cek Ulang Lokasi
        </Button>
      </div>
    );
  }

  const matchedOfficeName = locationVerification?.officeName ?? null;

  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <div
          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
            effectiveExempt && !matchedOfficeName
              ? 'bg-sky-50 text-sky-700'
              : 'bg-emerald-50 text-emerald-700'
          }`}
        >
          {matchedOfficeName || effectiveExempt ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <MapPin className="h-4 w-4" />
          )}
        </div>
        <div className="min-w-0 flex-1 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate font-semibold text-zinc-950">
              {matchedOfficeName
                ? `${matchedOfficeName}${distText ? ` • ${distText}` : ''}`
                : effectiveExempt
                  ? 'Bebas Lokasi Aktif'
                  : 'Lokasi GPS Terdeteksi'}
            </p>
            {matchedOfficeName && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
                Dalam Area
              </span>
            )}
            {effectiveExempt && (
              <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800 ring-1 ring-sky-200">
                Bebas Lokasi
              </span>
            )}
          </div>
          <div className="mt-1">
            <button
              type="button"
              onClick={() => setShowCoords((prev) => !prev)}
              aria-expanded={showCoords}
              className="inline-flex min-h-8 items-center gap-1 rounded-md text-xs font-medium text-zinc-600 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-900"
            >
              <span>
                {showCoords ? 'Sembunyikan detail lokasi' : 'Lihat detail lokasi'}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  showCoords ? 'rotate-180' : ''
                }`}
              />
            </button>
            {showCoords && (
              <p className="mt-1 break-words text-xs tabular-nums text-zinc-600">
                {geo.dmsText}
                {accuracy !== null ? ` • Akurasi ±${accuracy}m` : ''}
              </p>
            )}
          </div>
        </div>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={handleRefresh}
        title="Perbarui lokasi GPS"
        aria-label="Perbarui lokasi GPS"
        className="size-11 shrink-0 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950"
      >
        <RefreshCw className="h-4 w-4" />
      </Button>
    </div>
  );
}
