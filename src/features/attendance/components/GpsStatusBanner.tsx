'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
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
  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Lokasi GPS (Deteksi Otomatis)
          </h2>
          <p className="text-xs text-slate-500">
            Wajib terdeteksi otomatis dari perangkat, tidak bisa diketik manual.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700">
          <Lock className="h-3 w-3 text-slate-500" />
          Terkunci
        </span>
      </div>

      {geo.state === 'permission_denied' ? (
        <PermissionGuideCard
          kind="gps_denied"
          message={geo.errorMessage}
          onRetry={geo.refreshLocation}
        />
      ) : geo.state === 'unavailable' ||
        geo.state === 'timeout' ||
        geo.state === 'unsupported' ? (
        <PermissionGuideCard
          kind="gps_unavailable"
          message={geo.errorMessage}
          onRetry={geo.refreshLocation}
        />
      ) : geo.state === 'idle' || geo.state === 'loading' ? (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-950">
          <div className="flex items-start gap-2.5">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-amber-700" />
            <div className="text-xs leading-relaxed">
              <p className="font-semibold">
                Lokasi belum tercatat — absensi belum dapat dikumpulkan.
              </p>
              <p className="mt-0.5 text-amber-900">
                Sedang mendeteksi titik GPS Anda secara otomatis. Pastikan GPS
                HP menyala.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={geo.refreshLocation}
            className="min-h-11 w-full border-amber-300 bg-white text-xs font-semibold text-amber-950 hover:bg-amber-100"
          >
            <RefreshCw className="mr-2 h-3.5 w-3.5" />
            Deteksi Lokasi Sekarang
          </Button>
        </div>
      ) : !geo.isWithinRadius ? (
        <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-red-950">
          <div className="flex items-start gap-2.5">
            <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div className="text-xs leading-relaxed">
              <p className="font-semibold">
                Di luar area absensi ({officeName}) — belum bisa dikumpulkan
              </p>
              <p className="mt-0.5 text-red-900">
                Jarak Anda{' '}
                <strong className="tabular-nums">
                  {geo.distanceMeters ?? 0}m
                </strong>{' '}
                dari batas maksimal <strong>{radiusMeters}m</strong>.
              </p>
              {geo.latitude !== null && geo.longitude !== null && (
                <p className="mt-1 font-mono text-[11px] text-red-800">
                  Koordinat: {geo.latitude.toFixed(6)},{' '}
                  {geo.longitude.toFixed(6)}
                  {geo.accuracy !== null
                    ? ` (±${Math.round(geo.accuracy)}m)`
                    : ''}
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={geo.refreshLocation}
            className="min-h-11 w-full border-red-300 bg-white text-xs font-semibold text-red-900 hover:bg-red-100"
          >
            <RefreshCw className="mr-2 h-3.5 w-3.5" />
            Cek Ulang Lokasi
          </Button>
        </div>
      ) : geo.isLowAccuracy ? (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="text-xs leading-relaxed">
              <p className="font-semibold">
                Lokasi tercatat ({geo.distanceMeters ?? 0}m), sinyal GPS agak
                lemah
              </p>
              <p className="mt-0.5 text-amber-900">
                Akurasi ±{geo.accuracy !== null ? Math.round(geo.accuracy) : 0}m
                (disarankan geser sedikit ke area terbuka).
              </p>
              {geo.latitude !== null && geo.longitude !== null && (
                <p className="mt-1 font-mono text-[11px] text-amber-800">
                  {geo.latitude.toFixed(6)}, {geo.longitude.toFixed(6)}
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={geo.refreshLocation}
            className="min-h-11 w-full border-amber-300 bg-white text-xs font-semibold text-amber-950 hover:bg-amber-100"
          >
            <RefreshCw className="mr-2 h-3.5 w-3.5" />
            Perbarui Sinyal GPS
          </Button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-950">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div className="text-xs leading-relaxed">
              <p className="font-semibold">
                Lokasi Terdeteksi — Dalam Radius ({officeName})
              </p>
              <p className="text-emerald-900">
                Jarak <strong>{geo.distanceMeters ?? 0}m</strong> (batas{' '}
                {radiusMeters}m
                {geo.accuracy !== null
                  ? `, akurasi ±${Math.round(geo.accuracy)}m`
                  : ''}
                )
              </p>
              {geo.latitude !== null && geo.longitude !== null && (
                <p className="mt-0.5 font-mono text-[11px] text-emerald-800">
                  {geo.latitude.toFixed(6)}, {geo.longitude.toFixed(6)}
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={geo.refreshLocation}
            title="Perbarui lokasi"
            aria-label="Perbarui lokasi"
            className="h-10 w-10 shrink-0 text-emerald-700 hover:bg-emerald-100"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      )}
    </section>
  );
}
