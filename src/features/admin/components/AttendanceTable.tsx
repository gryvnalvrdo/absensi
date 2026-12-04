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
      <div className="flex items-center gap-1 text-zinc-700">
        {label && (
          <span className="shrink-0 font-medium text-zinc-400">{label}:</span>
        )}
        <p className="truncate font-medium" title={locationName ?? dms ?? ''}>
          {locationName ?? dms}
        </p>
      </div>
      <div className="flex items-center gap-2 text-[10px] text-zinc-400">
        {dms && <span className="truncate font-mono">{dms}</span>}
        <a
          href={`https://www.google.com/maps?q=${lat},${lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-0.5 font-medium text-zinc-600 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-950"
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
      title={caption}
      className="group relative flex flex-col items-center gap-0.5 focus:outline-none"
    >
      <div className="relative h-9 w-9 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 transition-all duration-150 group-hover:scale-105 group-hover:border-zinc-400">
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
      <span className="text-[10px] text-zinc-400 group-hover:text-zinc-900">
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
      {/* Mobile List */}
      <div className="divide-y divide-zinc-100 md:hidden">
        {rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-400">
            Belum ada data.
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
                className={`space-y-2.5 p-4 transition-colors ${
                  isRecent ? 'bg-emerald-50/40' : 'bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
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
                    <p className="text-xs text-zinc-500">{employee.position}</p>
                  </div>
                  <DailyCompletionBadge status={status} />
                </div>

                {log && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zinc-50 px-3 py-2 text-xs">
                    <div className="flex items-center gap-2 font-medium tabular-nums text-zinc-900">
                      <span>
                        {status === 'check_out_only'
                          ? '-'
                          : formatTimeId(log.check_in_at, checkInTz)}
                      </span>
                      <ArrowRight className="h-3 w-3 text-zinc-300" />
                      <span>
                        {log.check_out_at
                          ? formatTimeId(log.check_out_at, checkOutTz)
                          : '-'}
                      </span>
                    </div>
                    {status === 'complete' && (
                      <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-700 ring-1 ring-zinc-200/80">
                        {formatWorkDurationId(log.work_duration_minutes)}
                      </span>
                    )}
                  </div>
                )}

                {log &&
                  ((log.check_in_latitude !== null &&
                    log.check_in_longitude !== null) ||
                    (log.check_out_latitude !== null &&
                      log.check_out_longitude !== null)) && (
                    <div className="flex items-start gap-1.5 text-xs text-zinc-500">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <span className="truncate">
                        {log.check_out_location_name ??
                          log.check_in_location_name ??
                          log.check_out_dms ??
                          log.check_in_dms}
                      </span>
                    </div>
                  )}

                {log &&
                  (log.check_in_photo_url || log.check_out_photo_url) && (
                    <div className="flex items-center justify-end gap-2 pt-0.5">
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
            );
          })
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-zinc-200/80 bg-white hover:bg-white">
              <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                Anggota
              </TableHead>
              <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                Status
              </TableHead>
              <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                Waktu
              </TableHead>
              <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                Lokasi
              </TableHead>
              <TableHead className="text-right text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                Foto
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-10 text-center text-sm text-zinc-400"
                >
                  Belum ada data.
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
                      isRecent ? 'bg-emerald-50/40' : ''
                    }`}
                  >
                    <TableCell>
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
                        <p className="mt-0.5 text-xs text-zinc-500">
                          {employee.position}
                        </p>
                      </div>
                    </TableCell>

                    <TableCell>
                      <DailyCompletionBadge status={status} />
                    </TableCell>

                    <TableCell>
                      {!log ? (
                        <span className="text-xs text-zinc-300">-</span>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium tabular-nums text-zinc-900">
                            <span>
                              {status === 'check_out_only'
                                ? '-'
                                : formatTimeId(log.check_in_at, checkInTz)}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 text-zinc-300" />
                            <span>
                              {log.check_out_at ? (
                                formatTimeId(log.check_out_at, checkOutTz)
                              ) : (
                                <span className="text-xs font-normal text-zinc-400">
                                  -
                                </span>
                              )}
                            </span>
                          </div>

                          {status === 'complete' && (
                            <span className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
                              {formatWorkDurationId(log.work_duration_minutes)}
                            </span>
                          )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell>
                      {!log ? (
                        <span className="text-xs text-zinc-300">-</span>
                      ) : (
                        <div className="space-y-1">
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
                              <span className="text-xs text-zinc-300">-</span>
                            )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="text-right">
                      {!log ? (
                        <span className="text-xs text-zinc-300">-</span>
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
                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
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
