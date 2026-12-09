'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Crosshair, Loader2, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { parseGoogleMapsCoords } from '@/lib/geo/geofence';
import type { ApiResponse } from '@/types/attendance';

interface QuickAddLocationModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (locationName: string) => void;
}

function QuickAddLocationForm({
  onOpenChange,
  onSaved,
}: {
  onOpenChange: (open: boolean) => void;
  onSaved?: (locationName: string) => void;
}) {
  const [name, setName] = useState('');
  const [mapsPaste, setMapsPaste] = useState('');
  const [coordsParsed, setCoordsParsed] = useState(false);
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [radiusMeters, setRadiusMeters] = useState('50');
  const [locating, setLocating] = useState(false);
  const [resolvingUrl, setResolvingUrl] = useState(false);
  const [resolveHint, setResolveHint] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resolveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resolveTimerRef.current !== null) {
        window.clearTimeout(resolveTimerRef.current);
      }
    };
  }, []);

  const handleUseMyGps = () => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setError('Browser atau perangkat tidak mendukung GPS.');
      return;
    }

    setError(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(7));
        setLongitude(pos.coords.longitude.toFixed(7));
        setCoordsParsed(false);
        setLocating(false);
      },
      () => {
        setError(
          'Gagal membaca lokasi GPS saat ini. Pastikan izin lokasi aktif atau tempel link Google Maps.'
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const latNum = Number.parseFloat(latitude);
    const lngNum = Number.parseFloat(longitude);
    const radNum = Number.parseInt(radiusMeters, 10);

    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      setError('Latitude dan Longitude wajib diisi dengan angka valid.');
      return;
    }
    if (!Number.isFinite(radNum) || radNum < 5 || radNum > 5000) {
      setError('Radius harus antara 5 sampai 5000 meter.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          latitude: latNum,
          longitude: lngNum,
          radiusMeters: radNum,
          enabled: true,
          mapsUrl:
            mapsPaste.trim() ||
            `https://www.google.com/maps?q=${latNum},${lngNum}`,
        }),
      });
      const json = (await res.json()) as ApiResponse<{
        location: { id: string; name: string };
      }>;

      if (!res.ok || !json.success || !json.data) {
        setError(json.error ?? 'Gagal menambahkan lokasi kantor.');
        return;
      }

      const savedName = json.data.location.name;
      onOpenChange(false);
      onSaved?.(savedName);
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="quick-loc-name" className="text-xs">
          Nama Lokasi <span className="text-red-500">*</span>
        </Label>
        <Input
          id="quick-loc-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Contoh: Kantor Manado"
          minLength={2}
          maxLength={80}
          required
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="quick-loc-maps" className="text-xs">
            Tempel Link Google Maps / Koordinat
          </Label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={locating}
            onClick={handleUseMyGps}
            className="h-7 px-2 text-[11px]"
          >
            {locating ? (
              <>
                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                Membaca GPS...
              </>
            ) : (
              <>
                <Crosshair className="mr-1 h-3 w-3" />
                Pakai GPS Saya
              </>
            )}
          </Button>
        </div>
        <Input
          id="quick-loc-maps"
          value={mapsPaste}
          onChange={(e) => {
            const raw = e.target.value;
            setMapsPaste(raw);
            setResolveHint(null);
            if (resolveTimerRef.current !== null) {
              window.clearTimeout(resolveTimerRef.current);
              resolveTimerRef.current = null;
            }
            const parsed = parseGoogleMapsCoords(raw);
            if (parsed) {
              setLatitude(String(parsed.latitude));
              setLongitude(String(parsed.longitude));
              setCoordsParsed(true);
              return;
            }
            setCoordsParsed(false);

            const trimmed = raw.trim();
            if (
              !/^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(trimmed)
            ) {
              return;
            }

            resolveTimerRef.current = window.setTimeout(() => {
              setResolvingUrl(true);
              void (async () => {
                try {
                  const res = await fetch('/api/admin/locations/resolve-url', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ url: trimmed }),
                  });
                  const json = (await res.json()) as ApiResponse<{
                    latitude: number;
                    longitude: number;
                  }>;
                  if (res.ok && json.success && json.data) {
                    setLatitude(String(json.data.latitude));
                    setLongitude(String(json.data.longitude));
                    setCoordsParsed(true);
                  } else {
                    setResolveHint(
                      json.error ??
                        'Link pendek tidak terbaca, salin link Maps penuh.'
                    );
                  }
                } catch {
                  setResolveHint('Gagal mengonversi link pendek Maps.');
                } finally {
                  setResolvingUrl(false);
                }
              })();
            }, 350);
          }}
          placeholder="https://www.google.com/maps/... atau maps.app.goo.gl/..."
          className="text-xs"
        />
        {resolvingUrl && (
          <p className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
            <Loader2 className="h-3 w-3 animate-spin" />
            Mengambil koordinat dari link pendek...
          </p>
        )}
        {coordsParsed && !resolvingUrl && (
          <p className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
            <Check className="h-3 w-3" />
            Koordinat berhasil terbaca dari link.
          </p>
        )}
        {resolveHint && !resolvingUrl && (
          <p className="text-[11px] text-amber-700">{resolveHint}</p>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="space-y-1">
          <Label htmlFor="quick-loc-lat" className="text-[11px] text-zinc-600">
            Latitude <span className="text-red-500">*</span>
          </Label>
          <Input
            id="quick-loc-lat"
            type="number"
            step="any"
            value={latitude}
            onChange={(e) => setLatitude(e.target.value)}
            placeholder="1.474830"
            className="h-9 text-xs tabular-nums"
            required
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="quick-loc-lng" className="text-[11px] text-zinc-600">
            Longitude <span className="text-red-500">*</span>
          </Label>
          <Input
            id="quick-loc-lng"
            type="number"
            step="any"
            value={longitude}
            onChange={(e) => setLongitude(e.target.value)}
            placeholder="124.842079"
            className="h-9 text-xs tabular-nums"
            required
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="quick-loc-rad" className="text-[11px] text-zinc-600">
            Radius (m)
          </Label>
          <Input
            id="quick-loc-rad"
            type="number"
            min={5}
            max={5000}
            value={radiusMeters}
            onChange={(e) => setRadiusMeters(e.target.value)}
            className="h-9 text-xs"
            required
          />
        </div>
      </div>
      <p className="-mt-2 text-[11px] text-zinc-500">
        Radius adalah jarak maksimal dari titik kantor agar karyawan boleh absen.
      </p>

      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-900">
          {error}
        </p>
      )}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={submitting}
          onClick={() => onOpenChange(false)}
        >
          Batal
        </Button>
        <Button
          type="submit"
          disabled={submitting}
          className="bg-[#18181B] text-white hover:bg-zinc-800"
        >
          {submitting ? (
            <>
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              Menyimpan...
            </>
          ) : (
            <>
              <MapPin className="mr-1.5 h-4 w-4" />
              Simpan Lokasi
            </>
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function QuickAddLocationModal({
  open,
  onOpenChange,
  onSaved,
}: QuickAddLocationModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-zinc-200 bg-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-zinc-950">
            Tambah Lokasi Kantor
          </DialogTitle>
          <DialogDescription className="text-zinc-500">
            Lokasi baru langsung aktif sebagai titik radius absensi yang sah.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <QuickAddLocationForm onOpenChange={onOpenChange} onSaved={onSaved} />
        )}
      </DialogContent>
    </Dialog>
  );
}
