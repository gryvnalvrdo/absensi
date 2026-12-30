'use client';

import Link from 'next/link';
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
import { Button } from '@/components/ui/button';
import {
  SortableTableHead,
  type SortDirection,
} from '@/components/ui/sortable-table-head';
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

export type AttendanceSortKey = 'name' | 'status' | 'time' | 'location';

interface AttendanceTableProps {
  rows: DailyAttendanceRow[];
  fallbackTimezone: string;
  recentlyUpdatedIds?: Set<string>;
  selectedIds?: Set<string>;
  onToggleSelect?: (employeeId: string) => void;
  onToggleSelectAll?: () => void;
  sortKey?: AttendanceSortKey | null;
  sortDir?: SortDirection;
  onSort?: (key: AttendanceSortKey) => void;
  hasActiveFilter?: boolean;
  onResetFilters?: () => void;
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
      className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700"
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
  iconOnly = false,
  className,
}: {
  employeeName: string;
  onClick: () => void;
  iconOnly?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Lihat detail ${employeeName}`}
      aria-label={`Lihat detail ${employeeName}`}
      className={cn(
        iconOnly
          ? 'inline-flex size-7 items-center justify-center rounded-lg text-zinc-500 outline-none transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-zinc-900/20'
          : 'inline-flex min-h-8 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 outline-none hover:bg-zinc-50 focus-visible:ring-3 focus-visible:ring-ring/50',
        className
      )}
    >
      <Eye className="h-4 w-4" />
      {!iconOnly && 'Detail'}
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
        'inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs font-semibold text-zinc-800 outline-none hover:border-zinc-300 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-zinc-900/15',
        className
      )}
    >
      <UserCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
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
        'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-zinc-900/15',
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
    <div className="flex min-w-0 max-w-full items-center gap-1 text-xs">
      {label && (
        <span className="shrink-0 text-[11px] font-medium text-[#6B7280]">
          {label} ·
        </span>
      )}
      <span
        title={displayText ?? undefined}
        className="min-w-0 truncate font-medium text-[#232425]"
      >
        {displayText}
      </span>
      <a
        href={`https://www.google.com/maps?q=${lat},${lng}`}
        target="_blank"
        rel="noopener noreferrer"
        title="Buka di Google Maps"
        aria-label={`Buka peta lokasi ${displayText ?? ''}`}
        className="inline-flex size-5 shrink-0 items-center justify-center rounded text-[#6B7280] transition-colors hover:bg-zinc-100 hover:text-[#18181B]"
      >
        <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );
}

function sameLocationText(
  officeA?: string | null,
  locA?: string | null,
  officeB?: string | null,
  locB?: string | null
): boolean {
  if (officeA && officeB) {
    const baseA = officeA.replace(/\s*\(\d+\s*m\)\s*$/i, '').trim();
    const baseB = officeB.replace(/\s*\(\d+\s*m\)\s*$/i, '').trim();
    return baseA.length > 0 && baseA === baseB;
  }
  if (locA && locB) {
    return locA.trim() === locB.trim();
  }
  return false;
}

function PhotoThumbnail({
  url,
  alt,
  caption,
  compact = false,
  onClick,
}: {
  url: string | null;
  alt: string;
  caption: string;
  compact?: boolean;
  onClick: () => void;
}) {
  if (!url) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      title={caption}
      aria-label={alt}
      className={cn(
        'group relative flex items-center justify-center rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        compact ? 'size-7 shrink-0' : 'min-h-10 min-w-10 flex-col gap-0.5'
      )}
    >
      <div
        className={cn(
          'relative overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-black/[0.08] transition-all duration-150 group-hover:scale-105',
          compact ? 'h-7 w-7' : 'h-9 w-9'
        )}
      >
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
      {!compact && (
        <span className="text-xs text-zinc-600 group-hover:text-zinc-900">
          {caption}
        </span>
      )}
    </button>
  );
}

export function AttendanceTable({
  rows,
  fallbackTimezone,
  recentlyUpdatedIds,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  sortKey = null,
  sortDir = 'asc',
  onSort,
  hasActiveFilter = false,
  onResetFilters,
  onPreviewPhoto,
  onManualCheckIn,
  onOverrideTime,
}: AttendanceTableProps) {
  const selectionEnabled = Boolean(selectedIds && onToggleSelect);
  const allSelected =
    selectionEnabled &&
    rows.length > 0 &&
    rows.every((r) => selectedIds!.has(r.employee.id));
  const renderEmptyState = () => (
    <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-8 text-center">
      <p className="text-sm text-zinc-600">
        {hasActiveFilter
          ? 'Tidak ada data kehadiran yang cocok dengan pencarian atau filter.'
          : 'Belum ada data kehadiran pada tanggal ini.'}
      </p>
      {hasActiveFilter && onResetFilters ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onResetFilters}
          className="min-h-9 border-zinc-200 bg-white text-xs text-zinc-800 hover:bg-zinc-50"
        >
          Reset Filter
        </Button>
      ) : (
        <Link
          href="/admin/anggota"
          className="inline-flex min-h-9 items-center rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
        >
          Kelola Data Anggota
        </Link>
      )}
    </div>
  );

  return (
    <div>
      {/* Mobile & Tablet Card Grid (< 1024 px): menjaga Tablet 768 px bebas kolom Aksi terpotong */}
      <div className="divide-y divide-zinc-100 md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-4 lg:hidden">
        {rows.length === 0 ? (
          <div className="col-span-full">{renderEmptyState()}</div>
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
                className={cn(
                  'space-y-2.5 px-3.5 py-3.5 transition-colors md:rounded-2xl md:border md:border-black/[0.08] md:p-4 md:shadow-[0_1px_2px_rgba(0,0,0,0.03)]',
                  isRecent ? 'bg-[#DEF0E0]/45' : 'bg-white'
                )}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-[14px] font-semibold text-zinc-950">
                        {employee.full_name}
                      </p>
                      {isRecent && (
                        <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">
                          Baru
                        </span>
                      )}
                    </div>
                    <p
                      className={`mt-0.5 truncate text-xs ${
                        isEmployeePositionUnset(employee.position)
                          ? 'font-medium text-amber-700'
                          : 'text-zinc-600'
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
                          <p className="text-xs font-medium text-zinc-600 uppercase">
                            Masuk
                          </p>
                          <p className="truncate text-xs text-zinc-600">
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
                            <p className="text-xs font-medium text-zinc-600 uppercase">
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
                            <p className="text-xs font-medium text-zinc-600 uppercase">
                              Pulang
                            </p>
                            <p className="truncate text-xs font-semibold tabular-nums text-zinc-900">
                              {formatTimeId(log.check_out_at, checkOutTz)}
                            </p>
                          </div>
                        </button>
                      ) : (
                        <div className="flex min-h-[52px] flex-col justify-center rounded-xl border border-dashed border-zinc-200/90 bg-zinc-50/40 px-2.5 py-2">
                          <p className="text-xs font-medium text-zinc-600 uppercase">
                            Pulang
                          </p>
                          <p className="truncate text-xs text-zinc-600">
                            Belum pulang
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        {status === 'complete' && (
                          <p className="text-xs text-zinc-600">
                            Durasi:{' '}
                            <WorkDurationChip
                              log={log}
                              className="font-semibold text-zinc-800"
                            />
                          </p>
                        )}
                        {log.admin_note && (
                          <p className="line-clamp-1 text-xs text-zinc-600">
                            Catatan: {log.admin_note}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {(log.check_out_latitude ?? log.check_in_latitude) !==
                          null &&
                          (log.check_out_longitude ?? log.check_in_longitude) !==
                            null && (
                            <a
                              href={`https://www.google.com/maps?q=${log.check_out_latitude ?? log.check_in_latitude},${log.check_out_longitude ?? log.check_in_longitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
                            >
                              Peta
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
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
                          className="min-h-9"
                        />
                        {canManualIn && onManualCheckIn && (
                          <ManualCheckInButton
                            employeeName={employee.full_name}
                            onClick={() => onManualCheckIn(row)}
                            className="min-h-9 px-2.5"
                          />
                        )}
                        {canOverrideLate && onOverrideTime && (
                          <OverrideTimeButton
                            employeeName={employee.full_name}
                            isLate={log.is_late}
                            onClick={() => onOverrideTime(row)}
                            className="min-h-9 px-2.5"
                          />
                        )}
                      </div>
                    </div>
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

      {/* Desktop Table (>= 1024 px, tanpa scroll horizontal) */}
      <div className="hidden lg:block">
        <Table containerClassName="overflow-x-hidden" className="w-full table-fixed">
          <TableHeader>
            <TableRow className="border-b border-zinc-200/80 bg-[#FAFAFA] hover:bg-[#FAFAFA]">
              {selectionEnabled && (
                <TableHead className="w-9 pl-3.5 pr-0">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() => onToggleSelectAll?.()}
                    aria-label="Pilih semua anggota di halaman ini"
                    className="h-4 w-4 cursor-pointer rounded border-[#D4D7DC] accent-[#232425]"
                  />
                </TableHead>
              )}
              {onSort ? (
                <SortableTableHead
                  label="Nama"
                  active={sortKey === 'name'}
                  direction={sortDir}
                  onSort={() => onSort('name')}
                  className={selectionEnabled ? 'w-[22%]' : 'w-[24%] pl-4'}
                />
              ) : (
                <TableHead
                  className={cn(
                    'h-10 text-[13px] font-medium text-[#5F6368]',
                    selectionEnabled ? 'w-[22%]' : 'w-[24%] pl-4'
                  )}
                >
                  Nama
                </TableHead>
              )}
              {onSort ? (
                <SortableTableHead
                  label="Status"
                  active={sortKey === 'status'}
                  direction={sortDir}
                  onSort={() => onSort('status')}
                  className="w-[15%]"
                />
              ) : (
                <TableHead className="h-10 w-[15%] text-[13px] font-medium text-zinc-500">
                  Status
                </TableHead>
              )}
              {onSort ? (
                <SortableTableHead
                  label="Waktu"
                  active={sortKey === 'time'}
                  direction={sortDir}
                  onSort={() => onSort('time')}
                  className="w-[16%]"
                />
              ) : (
                <TableHead className="h-10 w-[16%] text-[13px] font-medium text-zinc-500">
                  Waktu
                </TableHead>
              )}
              {onSort ? (
                <SortableTableHead
                  label="Lokasi"
                  active={sortKey === 'location'}
                  direction={sortDir}
                  onSort={() => onSort('location')}
                  className="w-[24%]"
                />
              ) : (
                <TableHead className="h-10 w-[24%] text-[13px] font-medium text-zinc-500">
                  Lokasi
                </TableHead>
              )}
              <TableHead
                className={cn(
                  'h-10 pr-4 text-right text-[13px] font-medium whitespace-nowrap text-zinc-500',
                  selectionEnabled ? 'w-[19%]' : 'w-[21%]'
                )}
              >
                Aksi
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={selectionEnabled ? 6 : 5} className="p-0">
                  {renderEmptyState()}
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
                const isSelected = Boolean(selectedIds?.has(employee.id));

                return (
                  <TableRow
                    key={employee.id}
                    className={cn(
                      'border-b border-zinc-100/90 transition-colors hover:bg-[#FAFAFA]',
                      isRecent ? 'bg-[#DEF0E0]/35' : isSelected ? 'bg-[#ECF0FE]/45' : ''
                    )}
                  >
                    {selectionEnabled && (
                      <TableCell className="py-2.5 pl-3.5 pr-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => onToggleSelect?.(employee.id)}
                          aria-label={`Pilih ${employee.full_name}`}
                          className="h-4 w-4 cursor-pointer rounded border-[#D4D7DC] accent-[#232425]"
                        />
                      </TableCell>
                    )}
                    <TableCell className={cn('py-2.5 overflow-hidden', selectionEnabled ? '' : 'pl-4')}>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-xs font-semibold text-zinc-700">
                          {getInitials(employee.full_name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <p
                              title={employee.full_name}
                              className="truncate font-semibold text-zinc-950"
                            >
                              {employee.full_name}
                            </p>
                            {isRecent && (
                              <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">
                                Baru
                              </span>
                            )}
                          </div>
                          <p
                            className={`truncate text-xs ${
                              isEmployeePositionUnset(employee.position)
                                ? 'font-medium text-amber-700'
                                : 'text-zinc-500'
                            }`}
                          >
                            {formatEmployeePositionLabel(employee.position)}
                            {!log && row.office_name ? ` · ${row.office_name}` : ''}
                          </p>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="py-2.5 whitespace-normal">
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

                    <TableCell className="py-2.5 whitespace-normal">
                      {!log ? (
                        <span className="text-xs text-[#5F6368]">-</span>
                      ) : status === 'check_in_only' ? (
                        <span className="text-[13px] font-medium tabular-nums text-[#232425]">
                          {formatTimeId(log.check_in_at, checkInTz)}
                        </span>
                      ) : status === 'check_out_only' ? (
                        <span className="text-[13px] font-medium tabular-nums text-[#232425]">
                          Pulang{' '}
                          {log.check_out_at
                            ? formatTimeId(log.check_out_at, checkOutTz)
                            : '-'}
                        </span>
                      ) : (
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1 text-[13px] font-medium tabular-nums text-[#232425]">
                            <span>
                              {checkInTz === checkOutTz
                                ? formatTimeId(log.check_in_at, checkInTz).replace(/\s+(WIB|WITA|WIT)$/i, '')
                                : formatTimeId(log.check_in_at, checkInTz)}
                            </span>
                            <ArrowRight className="h-3 w-3 shrink-0 text-[#6B7280]" />
                            <span>
                              {log.check_out_at
                                ? formatTimeId(log.check_out_at, checkOutTz)
                                : '-'}
                            </span>
                          </div>
                          <WorkDurationChip
                            log={log}
                            className="inline-flex items-center rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[11px] font-medium text-[#55595E]"
                          />
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="py-2.5 overflow-hidden whitespace-normal">
                      {!log ? (
                        row.office_name ? (
                          <span
                            title={row.office_name}
                            className="flex min-w-0 items-center gap-1 text-xs text-[#5F6368]"
                          >
                            <MapPin className="h-3 w-3 shrink-0 text-[#5F6368]" />
                            <span className="truncate">{row.office_name}</span>
                          </span>
                        ) : (
                          <span className="text-xs text-[#5F6368]">-</span>
                        )
                      ) : status === 'complete' &&
                        log.check_in_latitude !== null &&
                        log.check_out_latitude !== null &&
                        sameLocationText(
                          log.check_in_office_name,
                          log.check_in_location_name,
                          log.check_out_office_name,
                          log.check_out_location_name
                        ) ? (
                        <LocationSummary
                          officeName={log.check_in_office_name ?? log.check_out_office_name}
                          locationName={log.check_in_location_name ?? log.check_out_location_name}
                          dms={log.check_in_dms ?? log.check_out_dms}
                          lat={log.check_in_latitude}
                          lng={log.check_in_longitude}
                        />
                      ) : (
                        <div className="min-w-0 space-y-0.5">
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
                              <span className="text-xs text-zinc-500">
                                {isManualIn ? 'Tanpa GPS (Admin)' : '-'}
                              </span>
                            )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="py-2.5 pr-4 text-right whitespace-normal">
                      <div className="flex flex-wrap items-center justify-end gap-1">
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
                              caption="Foto masuk"
                              compact
                              onClick={() => onPreviewPhoto(row, 'check_in')}
                            />
                            <PhotoThumbnail
                              url={log.check_out_photo_url}
                              alt={`Foto pulang ${employee.full_name}`}
                              caption="Foto pulang"
                              compact
                              onClick={() => onPreviewPhoto(row, 'check_out')}
                            />
                            <DetailButton
                              employeeName={employee.full_name}
                              iconOnly
                              onClick={() =>
                                onPreviewPhoto(
                                  row,
                                  status === 'check_out_only'
                                    ? 'check_out'
                                    : 'check_in'
                                )
                              }
                            />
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
