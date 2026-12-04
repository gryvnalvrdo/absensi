'use client';

import { ExternalLink, Eye, MapPin, ZoomIn } from 'lucide-react';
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
  onPreviewPhoto: (
    row: DailyAttendanceRow,
    tab: 'check_in' | 'check_out'
  ) => void;
}

const AVATAR_TONES = [
  'bg-stone-200/80 text-stone-800 border-stone-300/70',
  'bg-emerald-100/80 text-emerald-900 border-emerald-200/80',
  'bg-amber-100/80 text-amber-900 border-amber-200/80',
  'bg-orange-100/80 text-orange-900 border-orange-200/80',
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

function LocationCell({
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
    <div className="max-w-[235px] space-y-0.5 text-xs">
      {label && (
        <span className="font-semibold text-stone-500">{label}: </span>
      )}
      <p
        className="truncate font-medium text-stone-800"
        title={locationName ?? dms ?? ''}
      >
        {locationName ?? dms}
      </p>
      {dms && <p className="font-mono text-[10px] text-stone-500">{dms}</p>}
      <a
        href={`https://www.google.com/maps?q=${lat},${lng}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-700 underline decoration-stone-300 underline-offset-2 hover:text-stone-950"
      >
        Buka Peta
        <ExternalLink className="h-3 w-3" />
      </a>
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
      <div className="relative h-12 w-10 overflow-hidden rounded-lg border border-[#DCD6CA] bg-stone-100 shadow-xs transition-all duration-150 group-hover:scale-105 group-hover:border-stone-500 group-hover:shadow-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
          <ZoomIn className="h-4 w-4 text-white" />
        </div>
      </div>
      <span className="text-[10px] font-medium text-stone-500 group-hover:text-stone-900">
        {caption}
      </span>
    </button>
  );
}

export function AttendanceTable({
  rows,
  fallbackTimezone,
  onPreviewPhoto,
}: AttendanceTableProps) {
  return (
    <div className="space-y-4">
      {/* Tampilan Kartu Mobile */}
      <div className="space-y-3 md:hidden">
        {rows.length === 0 ? (
          <div className="rounded-2xl border border-[#E5E0D5] bg-white p-8 text-center text-sm text-stone-500">
            Tidak ada data anggota untuk filter ini.
          </div>
        ) : (
          rows.map((row) => {
            const { employee, completion_status: status, log } = row;
            const checkInTz = row.check_in_timezone ?? fallbackTimezone;
            const checkOutTz = row.check_out_timezone ?? checkInTz;

            return (
              <div
                key={employee.id}
                className="space-y-3 rounded-2xl border border-[#E5E0D5] bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <PersonAvatar id={employee.id} name={employee.full_name} />
                    <div>
                      <p className="font-semibold text-stone-900">
                        {employee.full_name}
                      </p>
                      <p className="text-xs text-stone-500">
                        {employee.position}
                      </p>
                    </div>
                  </div>
                  <DailyCompletionBadge status={status} />
                </div>

                {log && (
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#FAF8F4] p-3 text-xs">
                    <div>
                      <p className="text-stone-500">Masuk</p>
                      {status === 'check_out_only' ? (
                        <p className="mt-1 font-medium text-orange-800">
                          Tidak Absen Masuk
                        </p>
                      ) : (
                        <p className="mt-0.5 flex items-center gap-1.5 font-semibold tabular-nums text-stone-900">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                          {formatTimeId(log.check_in_at, checkInTz)}
                        </p>
                      )}
                    </div>

                    <div>
                      <p className="text-stone-500">Pulang</p>
                      {log.check_out_at ? (
                        <p className="mt-0.5 flex items-center gap-1.5 font-semibold tabular-nums text-stone-900">
                          <span className="h-1.5 w-1.5 rounded-full bg-stone-700" />
                          {formatTimeId(log.check_out_at, checkOutTz)}
                        </p>
                      ) : (
                        <p className="mt-0.5 text-stone-400">Belum Pulang</p>
                      )}
                    </div>
                  </div>
                )}

                {log &&
                  ((log.check_in_latitude !== null &&
                    log.check_in_longitude !== null) ||
                    (log.check_out_latitude !== null &&
                      log.check_out_longitude !== null)) && (
                    <div className="space-y-1.5 rounded-xl border border-[#EBE6DC] bg-[#FAF8F4]/70 p-2.5 text-xs">
                      {log.check_in_latitude !== null &&
                        log.check_in_longitude !== null && (
                          <div>
                            <p className="flex items-center gap-1 font-medium text-stone-800">
                              <MapPin className="h-3.5 w-3.5 text-emerald-700" />
                              Masuk:{' '}
                              {log.check_in_location_name ?? log.check_in_dms}
                            </p>
                            {log.check_in_dms && (
                              <p className="pl-4 font-mono text-[10px] text-stone-500">
                                {log.check_in_dms}
                              </p>
                            )}
                          </div>
                        )}
                      {log.check_out_latitude !== null &&
                        log.check_out_longitude !== null && (
                          <div>
                            <p className="flex items-center gap-1 font-medium text-stone-800">
                              <MapPin className="h-3.5 w-3.5 text-stone-600" />
                              Pulang:{' '}
                              {log.check_out_location_name ?? log.check_out_dms}
                            </p>
                            {log.check_out_dms && (
                              <p className="pl-4 font-mono text-[10px] text-stone-500">
                                {log.check_out_dms}
                              </p>
                            )}
                          </div>
                        )}
                    </div>
                  )}

                <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-stone-500">
                  <span className="inline-flex items-center rounded-full border border-[#E5E0D5] bg-[#FAF8F4] px-2.5 py-0.5 font-medium text-stone-800">
                    Durasi:{' '}
                    <strong className="ml-1">
                      {log && status === 'complete'
                        ? formatWorkDurationId(log.work_duration_minutes)
                        : '-'}
                    </strong>
                  </span>
                  {log && (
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
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Tampilan Tabel Desktop */}
      <div className="hidden overflow-hidden rounded-2xl border border-[#E5E0D5] bg-white shadow-xs md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-[#E5E0D5] bg-[#FAF8F4] hover:bg-[#FAF8F4]">
              <TableHead className="text-xs font-semibold text-stone-600">
                Anggota
              </TableHead>
              <TableHead className="text-xs font-semibold text-stone-600">
                Status
              </TableHead>
              <TableHead className="text-xs font-semibold text-stone-600">
                Masuk
              </TableHead>
              <TableHead className="text-xs font-semibold text-stone-600">
                Pulang
              </TableHead>
              <TableHead className="text-xs font-semibold text-stone-600">
                Durasi
              </TableHead>
              <TableHead className="text-xs font-semibold text-stone-600">
                Lokasi Terdeteksi (Derajat)
              </TableHead>
              <TableHead className="text-right text-xs font-semibold text-stone-600">
                Bukti Foto
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-10 text-center text-sm text-stone-500"
                >
                  Tidak ada data anggota untuk filter ini.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => {
                const { employee, completion_status: status, log } = row;
                const checkInTz = row.check_in_timezone ?? fallbackTimezone;
                const checkOutTz = row.check_out_timezone ?? checkInTz;

                return (
                  <TableRow
                    key={employee.id}
                    className={`border-b border-[#F0ECE3] transition-colors hover:bg-[#FCFBF8] ${
                      status === 'absent' ? 'bg-[#FAF9F6]' : ''
                    }`}
                  >
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <PersonAvatar
                          id={employee.id}
                          name={employee.full_name}
                        />
                        <div>
                          <p className="font-semibold text-stone-900">
                            {employee.full_name}
                          </p>
                          <p className="text-xs text-stone-500">
                            {employee.position}
                          </p>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell>
                      <DailyCompletionBadge status={status} />
                    </TableCell>

                    <TableCell>
                      {!log ? (
                        <span className="text-xs text-stone-400">-</span>
                      ) : status === 'check_out_only' ? (
                        <span className="text-xs font-medium text-orange-800">
                          Tidak Absen Masuk
                        </span>
                      ) : (
                        <p className="inline-flex items-center gap-1.5 text-sm font-medium tabular-nums text-stone-900">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                          {formatTimeId(log.check_in_at, checkInTz)}
                        </p>
                      )}
                    </TableCell>

                    <TableCell>
                      {!log ? (
                        <span className="text-xs text-stone-400">-</span>
                      ) : log.check_out_at ? (
                        <p className="inline-flex items-center gap-1.5 text-sm font-medium tabular-nums text-stone-900">
                          <span className="h-1.5 w-1.5 rounded-full bg-stone-700" />
                          {formatTimeId(log.check_out_at, checkOutTz)}
                        </p>
                      ) : (
                        <span className="text-xs text-stone-400">
                          Belum Pulang
                        </span>
                      )}
                    </TableCell>

                    <TableCell>
                      {log && status === 'complete' ? (
                        <span className="inline-flex items-center rounded-full border border-[#E5E0D5] bg-[#FAF8F4] px-2.5 py-0.5 text-xs font-medium text-stone-800">
                          {formatWorkDurationId(log.work_duration_minutes)}
                        </span>
                      ) : (
                        <span className="text-xs text-stone-400">-</span>
                      )}
                    </TableCell>

                    <TableCell>
                      {!log ? (
                        <span className="text-xs text-stone-400">-</span>
                      ) : (
                        <div className="space-y-2">
                          <LocationCell
                            label={
                              status === 'complete' ? 'Masuk' : undefined
                            }
                            locationName={log.check_in_location_name}
                            dms={log.check_in_dms}
                            lat={log.check_in_latitude}
                            lng={log.check_in_longitude}
                          />
                          <LocationCell
                            label={
                              status === 'complete' ? 'Pulang' : undefined
                            }
                            locationName={log.check_out_location_name}
                            dms={log.check_out_dms}
                            lat={log.check_out_latitude}
                            lng={log.check_out_longitude}
                          />
                          {log.check_in_latitude === null &&
                            log.check_out_latitude === null && (
                              <span className="text-xs text-stone-400">-</span>
                            )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="text-right">
                      {!log ? (
                        <span className="text-xs text-stone-400">-</span>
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
                                className="inline-flex items-center gap-1 rounded-lg border border-[#DCD6CA] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-200/60"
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
