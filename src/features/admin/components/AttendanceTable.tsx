'use client';

import { ArrowRight, ExternalLink, Eye, MapPin, ZoomIn } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { DailyCompletionBadge } from '@/components/shared/StatusBadge';
import { formatTimeId, formatWorkDurationId } from '@/lib/date/timeHelper';
import type { DailyAttendanceRow } from '@/types/attendance';

interface AttendanceTableProps {
  rows: DailyAttendanceRow[];
  fallbackTimezone: string;
  recentlyUpdatedIds?: Set<string>;
  onPreviewPhoto: (
    row: DailyAttendanceRow,
    tab: 'check_in' | 'check_out'
  ) => void;
}

const AVATAR_TONES = [
  'bg-zinc-100 text-zinc-800 border-zinc-200',
  'bg-emerald-50 text-emerald-800 border-emerald-200',
  'bg-amber-50 text-amber-800 border-amber-200',
  'bg-rose-50 text-rose-800 border-rose-200',
] as const;

function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length]!;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function PersonAvatar({ id, name }: { id: string; name: string }) {
  return (
    <div
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-semibold ${getAvatarTone(id)}`}
    >
      {getInitials(name)}
    </div>
  );
}

function LocationSummary({
  label,
  locationName,
  dms,
  lat,
  lng,
}: {
  label?: string;
  locationName: string | null;
  dms: string | null;
  lat: number | null;
  lng: number | null;
}) {
  if (lat === null || lng === null) {
    return null;
  }

  return (
    <div className="max-w-[230px] space-y-0.5 text-xs">
      <div className="flex items-center gap-1 text-zinc-800">
        {label && (
          <span className="shrink-0 font-semibold text-zinc-500">{label}:</span>
        )}
        <p className="truncate font-medium" title={locationName ?? dms ?? ''}>
          {locationName ?? dms}
        </p>
      </div>
      <div className="flex items-center gap-2 text-[10px] text-zinc-500">
        {dms && <span className="truncate font-mono">{dms}</span>}
        <a
          href={`https://www.google.com/maps?q=${lat},${lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-0.5 font-medium text-zinc-700 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-950"
        >
          Peta
          <ExternalLink className="h-2.5 w-2.5" />
        </a>
      </div>
    </div>
  );
}

function PhotoThumbnail({
  url,
  alt,
  caption,
  onClick,
}: {
  url: string | null;
  alt: string;
  caption: string;
  onClick: () => void;
}) {
  if (!url) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      title={`Klik untuk perbesar foto ${caption.toLowerCase()}`}
      className="group relative flex flex-col items-center gap-1 focus:outline-none"
    >
      <div className="relative h-10 w-10 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 transition-all duration-150 group-hover:scale-105 group-hover:border-zinc-400 group-hover:shadow-xs">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
          <ZoomIn className="h-3.5 w-3.5 text-white" />
        </div>
      </div>
      <span className="text-[10px] font-medium text-zinc-500 group-hover:text-zinc-950">
        {caption}
      </span>
    </button>
  );
}

export function AttendanceTable({
  rows,
  fallbackTimezone,
  recentlyUpdatedIds,
  onPreviewPhoto,
}: AttendanceTableProps) {
  return (
    <div>
      {/* Tampilan Kartu Mobile */}
      <div className="divide-y divide-zinc-100 md:hidden">
        {rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            Tidak ada data anggota untuk filter ini.
          </div>
        ) : (
          rows.map((row) => {
            const { employee, completion_status: status, log } = row;
            const checkInTz = row.check_in_timezone ?? fallbackTimezone;
            const checkOutTz = row.check_out_timezone ?? checkInTz;
            const isRecent = recentlyUpdatedIds?.has(employee.id) ?? false;

            return (
              <div
                key={employee.id}
                className={`space-y-3 p-4 transition-colors ${
                  isRecent ? 'bg-emerald-50/50' : 'bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <PersonAvatar id={employee.id} name={employee.full_name} />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold text-zinc-950">
                          {employee.full_name}
                        </p>
                        {isRecent && (
                          <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                            Baru
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500">
                        {employee.position}
                      </p>
                    </div>
                  </div>
                  <DailyCompletionBadge status={status} />
                </div>

                {log && (
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-zinc-50 p-3 text-xs">
                    <div>
                      <p className="text-zinc-500">Masuk</p>
                      {status === 'check_out_only' ? (
                        <p className="mt-1 font-medium text-orange-700">
                          Tidak Absen Masuk
                        </p>
                      ) : (
                        <p className="mt-0.5 flex items-center gap-1.5 font-semibold tabular-nums text-zinc-950">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          {formatTimeId(log.check_in_at, checkInTz)}
                        </p>
                      )}
                    </div>

                    <div>
                      <p className="text-zinc-500">Pulang</p>
                      {log.check_out_at ? (
                        <p className="mt-0.5 flex items-center gap-1.5 font-semibold tabular-nums text-zinc-950">
                          <span className="h-1.5 w-1.5 rounded-full bg-zinc-700" />
                          {formatTimeId(log.check_out_at, checkOutTz)}
                        </p>
                      ) : (
                        <p className="mt-0.5 text-zinc-400">Belum Pulang</p>
                      )}
                    </div>
                  </div>
                )}

                {log &&
                  ((log.check_in_latitude !== null &&
                    log.check_in_longitude !== null) ||
                    (log.check_out_latitude !== null &&
                      log.check_out_longitude !== null)) && (
                    <div className="space-y-1.5 rounded-xl border border-zinc-200/70 bg-zinc-50/70 p-2.5 text-xs">
                      {log.check_in_latitude !== null &&
                        log.check_in_longitude !== null && (
                          <div>
                            <p className="flex items-center gap-1 font-medium text-zinc-800">
                              <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                              Masuk:{' '}
                              {log.check_in_location_name ?? log.check_in_dms}
                            </p>
                            {log.check_in_dms && (
                              <p className="pl-4 font-mono text-[10px] text-zinc-500">
                                {log.check_in_dms}
                              </p>
                            )}
                          </div>
                        )}
                      {log.check_out_latitude !== null &&
                        log.check_out_longitude !== null && (
                          <div>
                            <p className="flex items-center gap-1 font-medium text-zinc-800">
                              <MapPin className="h-3.5 w-3.5 text-zinc-600" />
                              Pulang:{' '}
                              {log.check_out_location_name ?? log.check_out_dms}
                            </p>
                            {log.check_out_dms && (
                              <p className="pl-4 font-mono text-[10px] text-zinc-500">
                                {log.check_out_dms}
                              </p>
                            )}
                          </div>
                        )}
                    </div>
                  )}

                {log && (
                  <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-zinc-500">
                    <span className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-medium text-zinc-700">
                      Durasi:{' '}
                      <strong className="ml-1 text-zinc-950">
                        {status === 'complete'
                          ? formatWorkDurationId(log.work_duration_minutes)
                          : '-'}
                      </strong>
                    </span>
                    <div className="flex items-center gap-2">
                      <PhotoThumbnail
                        url={log.check_in_photo_url}
                        alt={`Foto masuk ${employee.full_name}`}
                        caption="Masuk"
                        onClick={() => onPreviewPhoto(row, 'check_in')}
                      />
                      <PhotoThumbnail
                        url={log.check_out_photo_url}
                        alt={`Foto pulang ${employee.full_name}`}
                        caption="Pulang"
                        onClick={() => onPreviewPhoto(row, 'check_out')}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Tampilan Tabel Desktop (Miller's Law: 5 Kolom Ringkas) */}
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-zinc-200/80 bg-zinc-50/80 hover:bg-zinc-50/80">
              <TableHead className="text-xs font-semibold text-zinc-500">
                Anggota
              </TableHead>
              <TableHead className="text-xs font-semibold text-zinc-500">
                Status
              </TableHead>
              <TableHead className="text-xs font-semibold text-zinc-500">
                Waktu &amp; Durasi
              </TableHead>
              <TableHead className="text-xs font-semibold text-zinc-500">
                Lokasi GPS
              </TableHead>
              <TableHead className="text-right text-xs font-semibold text-zinc-500">
                Bukti
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-12 text-center text-sm text-zinc-500"
                >
                  Tidak ada data anggota untuk filter ini.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => {
                const { employee, completion_status: status, log } = row;
                const checkInTz = row.check_in_timezone ?? fallbackTimezone;
                const checkOutTz = row.check_out_timezone ?? checkInTz;
                const isRecent = recentlyUpdatedIds?.has(employee.id) ?? false;

                return (
                  <TableRow
                    key={employee.id}
                    className={`border-b border-zinc-100 transition-colors hover:bg-zinc-50/70 ${
                      isRecent
                        ? 'bg-emerald-50/50'
                        : status === 'absent'
                          ? 'bg-zinc-50/30'
                          : ''
                    }`}
                  >
                    {/* Kolom 1: Anggota */}
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <PersonAvatar
                          id={employee.id}
                          name={employee.full_name}
                        />
                        <div>
                          <div className="flex items-center gap-1.5">
                            <p className="font-semibold text-zinc-950">
                              {employee.full_name}
                            </p>
                            {isRecent && (
                              <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                Baru
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-500">
                            {employee.position}
                          </p>
                        </div>
                      </div>
                    </TableCell>

                    {/* Kolom 2: Status */}
                    <TableCell>
                      <DailyCompletionBadge status={status} />
                    </TableCell>

                    {/* Kolom 3: Waktu & Durasi */}
                    <TableCell>
                      {!log ? (
                        <span className="text-xs text-zinc-400">
                          Belum ada catatan
                        </span>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium tabular-nums text-zinc-900">
                            {status === 'check_out_only' ? (
                              <span className="text-xs font-medium text-orange-700">
                                Tanpa Masuk
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                {formatTimeId(log.check_in_at, checkInTz)}
                              </span>
                            )}

                            <ArrowRight className="h-3.5 w-3.5 text-zinc-300" />

                            {log.check_out_at ? (
                              <span className="inline-flex items-center gap-1.5">
                                <span className="h-1.5 w-1.5 rounded-full bg-zinc-700" />
                                {formatTimeId(log.check_out_at, checkOutTz)}
                              </span>
                            ) : (
                              <span className="text-xs font-normal text-zinc-400">
                                Belum pulang
                              </span>
                            )}
                          </div>

                          {status === 'complete' && (
                            <span className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-700">
                              Durasi:{' '}
                              {formatWorkDurationId(log.work_duration_minutes)}
                            </span>
                          )}
                        </div>
                      )}
                    </TableCell>

                    {/* Kolom 4: Lokasi GPS */}
                    <TableCell>
                      {!log ? (
                        <span className="text-xs text-zinc-400">-</span>
                      ) : (
                        <div className="space-y-1.5">
                          <LocationSummary
                            label={status === 'complete' ? 'Masuk' : undefined}
                            locationName={log.check_in_location_name}
                            dms={log.check_in_dms}
                            lat={log.check_in_latitude}
                            lng={log.check_in_longitude}
                          />
                          <LocationSummary
                            label={status === 'complete' ? 'Pulang' : undefined}
                            locationName={log.check_out_location_name}
                            dms={log.check_out_dms}
                            lat={log.check_out_latitude}
                            lng={log.check_out_longitude}
                          />
                          {log.check_in_latitude === null &&
                            log.check_out_latitude === null && (
                              <span className="text-xs text-zinc-400">-</span>
                            )}
                        </div>
                      )}
                    </TableCell>

                    {/* Kolom 5: Bukti Foto */}
                    <TableCell className="text-right">
                      {!log ? (
                        <span className="text-xs text-zinc-400">-</span>
                      ) : (
                        <div className="inline-flex items-center justify-end gap-2">
                          <PhotoThumbnail
                            url={log.check_in_photo_url}
                            alt={`Foto masuk ${employee.full_name}`}
                            caption="Masuk"
                            onClick={() => onPreviewPhoto(row, 'check_in')}
                          />
                          <PhotoThumbnail
                            url={log.check_out_photo_url}
                            alt={`Foto pulang ${employee.full_name}`}
                            caption="Pulang"
                            onClick={() => onPreviewPhoto(row, 'check_out')}
                          />
                          {!log.check_in_photo_url &&
                            !log.check_out_photo_url && (
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewPhoto(
                                    row,
                                    status === 'check_out_only'
                                      ? 'check_out'
                                      : 'check_in'
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Detail
                              </button>
                            )}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
