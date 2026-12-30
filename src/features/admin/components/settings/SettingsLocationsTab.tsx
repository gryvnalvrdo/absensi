'use client';

import {
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { InfoTooltip } from '@/components/ui/tooltip';
import type { OfficeLocation } from '@/lib/attendance/policyConfig';

interface SettingsLocationsTabProps {
  enforceGeofence: boolean;
  setEnforceGeofence: (val: boolean) => void;
  addOffice: () => void;
  officeLocations: OfficeLocation[];
  updateOffice: (idx: number, patch: Partial<OfficeLocation>) => void;
  removeOffice: (idx: number) => void;
  locatingIdx: number | null;
  handleFillOfficeWithGps: (idx: number) => void;
  handleOfficeMapsInputChange: (idx: number, officeId: string, raw: string) => void;
  resolvingIdx: number | null;
  resolveHintById: Record<string, string>;
  maxGpsAccuracyMeters: number;
  setMaxGpsAccuracyMeters: (val: number) => void;
}

export function SettingsLocationsTab({
  enforceGeofence,
  setEnforceGeofence,
  addOffice,
  officeLocations,
  updateOffice,
  removeOffice,
  locatingIdx,
  handleFillOfficeWithGps,
  handleOfficeMapsInputChange,
  resolvingIdx,
  resolveHintById,
  maxGpsAccuracyMeters,
  setMaxGpsAccuracyMeters,
}: SettingsLocationsTabProps) {
  return (
    <div className="surface-card space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-[#5F6368]" />
          <h2 className="text-sm font-semibold text-[#232425]">
            Batas Area Kantor (GPS)
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[10px] border border-[#D4D7DC] bg-zinc-50/80 px-3 py-1.5 transition-colors hover:border-[#A8AEB8] hover:bg-zinc-100/80 select-none lg:min-h-9">
            <span
              className={`text-xs font-medium ${
                enforceGeofence ? 'text-[#232425]' : 'text-[#5F6368]'
              }`}
            >
              {enforceGeofence ? 'Batas Area Aktif' : 'Bebas Lokasi'}
            </span>
            <Switch
              size="sm"
              checked={enforceGeofence}
              onCheckedChange={setEnforceGeofence}
            />
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addOffice}
            className="min-h-11 rounded-full px-3.5 text-xs lg:min-h-9"
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            Tambah Kantor
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {officeLocations.map((office, idx) => {
          const nameId = `office-${office.id}-name`;
          const latId = `office-${office.id}-lat`;
          const lngId = `office-${office.id}-lng`;
          const radiusId = `office-${office.id}-radius`;
          const mapsId = `office-${office.id}-maps`;

          return (
            <div
              key={office.id}
              className="space-y-3 rounded-2xl border border-black/[0.08] bg-[#FAFAFA] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <Label htmlFor={nameId} className="sr-only">
                    Nama kantor {idx + 1}
                  </Label>
                  <Input
                    id={nameId}
                    value={office.name}
                    onChange={(e) => updateOffice(idx, { name: e.target.value })}
                    className="h-11 bg-white font-semibold lg:h-9"
                    required
                  />
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] border border-[#D4D7DC] bg-white px-2.5 py-1 transition-colors hover:border-[#A8AEB8] select-none lg:min-h-9">
                    <span
                      className={`text-xs font-medium ${
                        office.enabled ? 'text-[#232425]' : 'text-[#5F6368]'
                      }`}
                    >
                      {office.enabled ? 'Aktif' : 'Nonaktif'}
                    </span>
                    <Switch
                      size="sm"
                      checked={office.enabled}
                      onCheckedChange={(checked) =>
                        updateOffice(idx, { enabled: checked })
                      }
                    />
                  </label>
                  {officeLocations.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeOffice(idx)}
                      aria-label={`Hapus ${office.name}`}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[#5F6368] transition-colors hover:bg-[#FEF1EB] hover:text-[#BF3500] lg:min-h-9 lg:min-w-9"
                    >
                      <Trash2 className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor={latId} className="text-xs text-[#5F6368]">
                    Latitude
                  </Label>
                  <Input
                    id={latId}
                    type="number"
                    step="any"
                    value={office.latitude}
                    onChange={(e) => {
                      const v = Number.parseFloat(e.target.value);
                      if (Number.isFinite(v)) {
                        updateOffice(idx, { latitude: v });
                      }
                    }}
                    className="h-11 bg-white tabular-nums lg:h-9"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={lngId} className="text-xs text-[#5F6368]">
                    Longitude
                  </Label>
                  <Input
                    id={lngId}
                    type="number"
                    step="any"
                    value={office.longitude}
                    onChange={(e) => {
                      const v = Number.parseFloat(e.target.value);
                      if (Number.isFinite(v)) {
                        updateOffice(idx, { longitude: v });
                      }
                    }}
                    className="h-11 bg-white tabular-nums lg:h-9"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={radiusId} className="text-xs text-[#5F6368]">
                    Radius (m)
                  </Label>
                  <Input
                    id={radiusId}
                    type="number"
                    min={5}
                    max={5000}
                    value={office.radiusMeters}
                    onChange={(e) => {
                      const v = Number.parseInt(e.target.value, 10);
                      if (Number.isFinite(v)) {
                        updateOffice(idx, { radiusMeters: v });
                      }
                    }}
                    className="h-11 bg-white tabular-nums lg:h-9"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor={mapsId} className="text-xs text-[#5F6368]">
                    Tempel Link Google Maps / Koordinat
                  </Label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={locatingIdx === idx}
                      onClick={() => handleFillOfficeWithGps(idx)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#2A58EF] transition-colors hover:bg-[#ECF0FE] disabled:opacity-50 lg:min-h-7"
                    >
                      {locatingIdx === idx ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Crosshair className="h-3.5 w-3.5" />
                      )}
                      Pakai GPS Saya
                    </button>
                    <a
                      href={`https://www.google.com/maps?q=${office.latitude},${office.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#5F6368] transition-colors hover:bg-zinc-200/60 hover:text-[#232425] lg:min-h-7"
                    >
                      Maps
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
                <Input
                  id={mapsId}
                  type="text"
                  value={office.mapsUrl ?? ''}
                  onChange={(e) =>
                    handleOfficeMapsInputChange(idx, office.id, e.target.value)
                  }
                  placeholder="https://www.google.com/maps?q=... atau maps.app.goo.gl/..."
                  className="h-11 bg-white lg:h-9"
                />
                {resolvingIdx === idx ? (
                  <p className="inline-flex items-center gap-1 text-xs text-[#5F6368]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Mengambil koordinat dari link Google Maps...
                  </p>
                ) : resolveHintById[office.id] ? (
                  <p className="text-xs font-medium text-[#166B1D]">
                    {resolveHintById[office.id]}
                  </p>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <div className="space-y-3 border-t border-zinc-100 pt-3">
        <div className="grid grid-cols-1 gap-2 rounded-xl bg-[#FAFAFA] px-3.5 py-3 text-xs leading-relaxed text-[#5F6368] sm:grid-cols-2">
          <p>
            <strong className="text-[#232425]">Radius (m):</strong> Jarak
            maksimal dari titik pin kantor tempat karyawan masih boleh absen.
          </p>
          <p>
            <strong className="text-[#232425]">
              Batas Akurasi GPS Maksimal:
            </strong>{' '}
            Toleransi meleset sinyal GPS HP (bukan jarak ke kantor). Jika sinyal
            lebih lemah dari angka ini, absen ditahan agar lokasi tetap akurat.
            Isi <code>0</code> untuk menonaktifkan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <Label
              htmlFor="max-gps-acc"
              className="text-xs font-medium text-[#5F6368]"
            >
              Batas Akurasi GPS Maksimal (meter)
            </Label>
            <InfoTooltip
              label="Penjelasan batas akurasi GPS"
              content="Toleransi ketepatan sinyal GPS HP. Nilai kecil (mis. 50–100 m) menolak sinyal yang sangat meleset di dalam gedung tertutup."
            />
          </div>
          <Input
            id="max-gps-acc"
            type="number"
            min={0}
            max={5000}
            value={maxGpsAccuracyMeters}
            onChange={(e) => {
              const v = Number.parseInt(e.target.value, 10);
              if (Number.isFinite(v)) {
                setMaxGpsAccuracyMeters(v);
              }
            }}
            className="h-11 w-28 bg-white tabular-nums lg:h-9"
            required
          />
        </div>
      </div>
    </div>
  );
}
