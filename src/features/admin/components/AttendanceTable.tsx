'use client';

import {
  AlertTriangle,
  ArrowRight,
  Clock,
  ExternalLink,
  Eye,
  MapPin,
  UserCheck,
  ZoomIn,
} from 'lucide-react';
import { cn } from 'cn';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DailyCompletionBadge,
  LatenessBadge,
  ManualAdminBadge,
} from '@/components/shared/StatusBadge';
import { CHECK_OUT_ONLY_MARKER } from '@/lib/attendance/dailyState';
import {
  formatEmployeePositionLabel,
  isEmployeePositionUnset,
} from '@/lib/attendance/personName';
import { formatTimeId, formatWorkDurationId } from '@/lib/date/timeHelper';
import type {
  AttendanceLogWithEmployee,
  DailyAttendanceRow,
} from '@/types/attendance';

interface AttendanceTableProps {
  rows: DailyAttendanceRow[];
  fallbackTimezone: string;
  recentlyUpdatedIds?: Set<string>;
  onPreviewPhoto: (
    row: DailyAttendanceRow,
    tab: 'check_in' | 'check_out'
  ) => void;
  onManualCheckIn?: (row: DailyAttendanceRow) => void;
  onOverrideTime?: (row: DailyAttendanceRow) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function getAnomalySummary(note: string | null | undefined): string | null {
  if (!note) return null;
  const parts = note
    .split(' | ')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.includes(CHECK_OUT_ONLY_MARKER));
  return parts.length > 0 ? parts.join('\n') : null;
}

function isCheckOutBeforeCheckIn(log: AttendanceLogWithEmployee): boolean {
  if (!log.check_out_at) return false;
  const checkInMs = Date.parse(log.check_in_at);
  const checkOutMs = Date.parse(log.check_out_at);
  return (
    Number.isFinite(checkInMs) &&
    Number.isFinite(checkOutMs) &&
    checkOutMs < checkInMs
  );
}

function AnomalyBadge({ summary }: { summary: string }) {
  return (
    <span
      title={summary}
      className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700"
    >
      <AlertTriangle className="h-3 w-3 shrink-0" />
      Anomali
      <span className="sr-only">: {summary}</span>
    </span>
  );
}

function WorkDurationChip({
  log,
  className,
}: {
  log: AttendanceLogWithEmployee;
  className: string;
}) {
  const reversed = isCheckOutBeforeCheckIn(log);
  return (
    <span
      title={
        reversed
          ? 'Jam pulang tercatat lebih awal dari jam masuk, durasi tidak dihitung.'
          : undefined
      }
      className={cn(className, reversed && 'text-amber-800')}
    >
      {reversed
        ? 'Pulang sebelum masuk'
        : formatWorkDurationId(log.work_duration_minutes)}
    </span>
  );
}

function DetailButton({
  employeeName,
  onClick,
  className,
}: {
  employeeName: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Lihat detail ${employeeName}`}
      className={cn(
        'inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 outline-none hover:bg-zinc-50 focus-visible:ring-3 focus-visible:ring-ring/50',
        className
      )}
    >
      <Eye className="h-3.5 w-3.5" />
      Detail
    </button>
  );
}

function ManualCheckInButton({
  employeeName,
  onClick,
  className,
}: {
  employeeName: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Absenkan ${employeeName}`}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-800 outline-none hover:border-zinc-300 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-zinc-900/15',
        className
      )}
    >
      <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
      Absenkan
    </button>
  );
}

function OverrideTimeButton({
  employeeName,
  isLate,
  onClick,
  className,
}: {
  employeeName: string;
  isLate?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Ubah jam ${employeeName}`}
      className={cn(
        'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-zinc-900/15',
        isLate
          ? 'border-amber-200 bg-amber-50/90 text-amber-800 hover:bg-amber-100/80 hover:text-amber-950'
          : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950',
        className
      )}
    >
      <Clock className="h-3.5 w-3.5 shrink-0" />
      Ubah Jam
    </button>
  );
}

function LocationSummary({
  label,
  officeName,
  locationName,
  dms,
  lat,
  lng,
}: {
  label?: string;
  officeName?: string | null;
  locationName: string | null;
  dms: string | null;
  lat: number | null;
  lng: number | null;
}) {
  if (lat === null || lng === null) {
    return null;
  }

  const displayText = officeName ?? locationName ?? dms;

  return (
    <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
      {label && (
        <span className="shrink-0 text-[11px] font-medium text-zinc-400">
          {label}:
        </span>
      )}
      <p className="max-w-[280px] whitespace-normal break-words leading-snug font-medium text-zinc-700">
        {displayText}
      </p>
      <a
        href={`https://www.google.com/maps?q=${lat},${lng}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-zinc-500 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-950"
      >
        Peta
        <ExternalLink className="h-2.5 w-2.5" />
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
      title={caption}
      className="group relative flex min-h-10 min-w-10 flex-col items-center justify-center gap-0.5 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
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
      <span className="text-[10px] text-zinc-500 group-hover:text-zinc-900">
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
  onManualCheckIn,
  onOverrideTime,
}: AttendanceTableProps) {
  return (
    <div>
      {/* Mobile List */}
      <div className="divide-y divide-zinc-100 md:hidden">
        {rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            Belum ada data.
          </div>
        ) : (
          rows.map((row) => {
            const { employee, completion_status: status, log } = row;
            const checkInTz = row.check_in_timezone ?? fallbackTimezone;
            const checkOutTz = row.check_out_timezone ?? checkInTz;
            const isRecent = recentlyUpdatedIds?.has(employee.id) ?? false;
            const anomalySummary = getAnomalySummary(log?.anomaly_note);
            const isManualIn =
              log?.status === 'manual_admin' && status !== 'check_out_only';
            const canManualIn =
              Boolean(onManualCheckIn) &&
              (status === 'absent' || status === 'check_out_only');
            const canOverrideLate = Boolean(onOverrideTime && log?.is_late);
            const mobileLocationLabel = log
              ? log.check_out_office_name ??
                log.check_in_office_name ??
                log.check_out_location_name ??
                log.check_in_location_name ??
                log.check_out_dms ??
                log.check_in_dms
              : null;
            const subtitleLocation = mobileLocationLabel ?? row.office_name;
            const positionLabel = formatEmployeePositionLabel(employee.position);

            return (
              <div
                key={employee.id}
                className={`space-y-2.5 px-3.5 py-3.5 transition-colors ${
                  isRecent ? 'bg-emerald-50/40' : 'bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-[14px] font-semibold text-zinc-950">
                        {employee.full_name}
                      </p>
                      {isRecent && (
                        <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Baru
                        </span>
                      )}
                    </div>
                    <p
                      className={`mt-0.5 truncate text-xs ${
                        isEmployeePositionUnset(employee.position)
                          ? 'font-medium text-amber-700'
                          : 'text-zinc-500'
                      }`}
                    >
                      {subtitleLocation
                        ? `${positionLabel} • ${subtitleLocation}`
                        : positionLabel}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <DailyCompletionBadge status={status} />
                    {log?.is_late && (
                      <LatenessBadge lateMinutes={log.late_minutes} />
                    )}
                    {isManualIn && <ManualAdminBadge />}
                    {anomalySummary && <AnomalyBadge summary={anomalySummary} />}
                  </div>
                </div>

                {log ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      {status === 'check_out_only' ? (
                        <div className="flex min-h-[52px] flex-col justify-center rounded-xl border border-dashed border-zinc-200/90 bg-zinc-50/50 px-2.5 py-2">
                          <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
                            Masuk
                          </p>
                          <p className="truncate text-xs text-zinc-400">
                            Tidak tercatat
                          </p>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onPreviewPhoto(row, 'check_in')}
                          aria-label={`Lihat detail masuk ${employee.full_name}`}
                          className="flex min-h-[52px] w-full items-center gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2 text-left transition-colors outline-none hover:border-zinc-300 hover:bg-zinc-100/70 focus-visible:ring-2 focus-visible:ring-zinc-900/15"
                        >
                          {log.check_in_photo_url && (
                            <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-zinc-200/90 bg-zinc-100">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={log.check_in_photo_url}
                                alt={`Foto masuk ${employee.full_name}`}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover"
                              />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
                              Masuk
                            </p>
                            <p className="truncate text-xs font-semibold tabular-nums text-zinc-900">
                              {formatTimeId(log.check_in_at, checkInTz)}
                            </p>
                          </div>
                        </button>
                      )}

                      {log.check_out_at ? (
                        <button
                          type="button"
                          onClick={() => onPreviewPhoto(row, 'check_out')}
                          aria-label={`Lihat detail pulang ${employee.full_name}`}
                          className="flex min-h-[52px] w-full items-center gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2 text-left transition-colors outline-none hover:border-zinc-300 hover:bg-zinc-100/70 focus-visible:ring-2 focus-visible:ring-zinc-900/15"
                        >
                          {log.check_out_photo_url && (
                            <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-zinc-200/90 bg-zinc-100">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={log.check_out_photo_url}
                                alt={`Foto pulang ${employee.full_name}`}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover"
                              />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
                              Pulang
                            </p>
                            <p className="truncate text-xs font-semibold tabular-nums text-zinc-900">
                              {formatTimeId(log.check_out_at, checkOutTz)}
                            </p>
                          </div>
                        </button>
                      ) : (
                        <div className="flex min-h-[52px] flex-col justify-center rounded-xl border border-dashed border-zinc-200/90 bg-zinc-50/40 px-2.5 py-2">
                          <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
                            Pulang
                          </p>
                          <p className="truncate text-xs text-zinc-400">
                            Belum pulang
                          </p>
                        </div>
                      )}
                    </div>

                    {(status === 'complete' ||
                      log.admin_note ||
                      canManualIn ||
                      canOverrideLate) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          {status === 'complete' && (
                            <p className="text-[11px] text-zinc-500">
                              Durasi:{' '}
                              <WorkDurationChip
                                log={log}
                                className="font-semibold text-zinc-800"
                              />
                            </p>
                          )}
                          {log.admin_note && (
                            <p className="line-clamp-1 text-[11px] text-zinc-500">
                              Catatan: {log.admin_note}
                            </p>
                          )}
                        </div>
                        {(canManualIn || canOverrideLate) && (
                          <div className="flex shrink-0 items-center gap-2">
                            {canManualIn && onManualCheckIn && (
                              <ManualCheckInButton
                                employeeName={employee.full_name}
                                onClick={() => onManualCheckIn(row)}
                                className="h-8 px-2.5"
                              />
                            )}
                            {canOverrideLate && onOverrideTime && (
                              <OverrideTimeButton
                                employeeName={employee.full_name}
                                isLate={log.is_late}
                                onClick={() => onOverrideTime(row)}
                                className="h-8 px-2.5"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  canManualIn &&
                  onManualCheckIn && (
                    <div className="flex justify-end pt-0.5">
                      <ManualCheckInButton
                        employeeName={employee.full_name}
                        onClick={() => onManualCheckIn(row)}
                        className="h-8 px-2.5"
                      />
                    </div>
                  )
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
              <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                Anggota
              </TableHead>
              <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                Status
              </TableHead>
              <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                Waktu
              </TableHead>
              <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                Lokasi
              </TableHead>
              <TableHead className="text-right text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                Aksi
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-10 text-center text-sm text-zinc-500"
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
                const anomalySummary = getAnomalySummary(log?.anomaly_note);
                const isManualIn =
                  log?.status === 'manual_admin' && status !== 'check_out_only';
                const canManualIn =
                  Boolean(onManualCheckIn) &&
                  (status === 'absent' || status === 'check_out_only');

                return (
                  <TableRow
                    key={employee.id}
                    className={`border-b border-zinc-100 transition-colors hover:bg-zinc-50/70 ${
                      isRecent ? 'bg-emerald-50/40' : ''
                    }`}
                  >
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-bold text-zinc-700">
                          {getInitials(employee.full_name)}
                        </div>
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
                          <p
                            className={`mt-0.5 text-xs ${
                              isEmployeePositionUnset(employee.position)
                                ? 'font-medium text-amber-700'
                                : 'text-zinc-500'
                            }`}
                          >
                            {formatEmployeePositionLabel(employee.position)}
                          </p>
                          {row.office_name && (
                            <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                              <MapPin className="h-2.5 w-2.5 text-zinc-400" />
                              {row.office_name}
                            </span>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <DailyCompletionBadge status={status} />
                        {log?.is_late && (
                          <LatenessBadge lateMinutes={log.late_minutes} />
                        )}
                        {isManualIn && <ManualAdminBadge />}
                        {anomalySummary && (
                          <AnomalyBadge summary={anomalySummary} />
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="whitespace-normal">
                      {!log ? (
                        <span className="text-xs text-zinc-400">-</span>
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
                            <WorkDurationChip
                              log={log}
                              className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-600"
                            />
                          )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="whitespace-normal">
                      {!log ? (
                        <span className="text-xs text-zinc-400">-</span>
                      ) : (
                        <div className="space-y-1">
                          <LocationSummary
                            label={status === 'complete' ? 'Masuk' : undefined}
                            officeName={log.check_in_office_name}
                            locationName={log.check_in_location_name}
                            dms={log.check_in_dms}
                            lat={log.check_in_latitude}
                            lng={log.check_in_longitude}
                          />
                          <LocationSummary
                            label={status === 'complete' ? 'Pulang' : undefined}
                            officeName={log.check_out_office_name}
                            locationName={log.check_out_location_name}
                            dms={log.check_out_dms}
                            lat={log.check_out_latitude}
                            lng={log.check_out_longitude}
                          />
                          {log.check_in_latitude === null &&
                            log.check_out_latitude === null && (
                              <span className="text-xs text-zinc-400">
                                {isManualIn ? 'Tanpa GPS (Admin)' : '-'}
                              </span>
                            )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {canManualIn && onManualCheckIn && (
                          <ManualCheckInButton
                            employeeName={employee.full_name}
                            onClick={() => onManualCheckIn(row)}
                          />
                        )}
                        {onOverrideTime && log?.is_late && (
                          <OverrideTimeButton
                            employeeName={employee.full_name}
                            isLate
                            onClick={() => onOverrideTime(row)}
                          />
                        )}
                        {log && (
                          <>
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
                                <DetailButton
                                  employeeName={employee.full_name}
                                  onClick={() =>
                                    onPreviewPhoto(
                                      row,
                                      status === 'check_out_only'
                                        ? 'check_out'
                                        : 'check_in'
                                    )
                                  }
                                />
                              )}
                          </>
                        )}
                      </div>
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
