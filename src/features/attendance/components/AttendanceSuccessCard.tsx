'use client';

import { CheckCircle2, Clock, LogIn, LogOut, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DailyCompletionBadge } from '@/components/shared/StatusBadge';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
  type DailyCompletionStatus,
} from '@/lib/attendance/dailyState';
import {
  formatDateId,
  formatTimeId,
  formatWorkDurationId,
} from '@/lib/date/timeHelper';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import type {
  AttendanceLog,
  EmployeePublic,
  PublicTodayLogSummary,
} from '@/types/attendance';

interface AttendanceSuccessCardProps {
  employee: EmployeePublic;
  log: AttendanceLog | PublicTodayLogSummary;
  timezone: string;
  workDurationMinutes: number | null;
  locationName?: string | null;
  dmsCoords?: string | null;
  previewDataUrl?: string | null;
  justSubmittedAction?: 'check_in' | 'check_out' | null;
  onStartCheckOut?: () => void;
  onStartCheckIn?: () => void;
}

export function AttendanceSuccessCard({
  employee,
  log,
  timezone,
  workDurationMinutes,
  locationName,
  dmsCoords,
  previewDataUrl,
  justSubmittedAction,
  onStartCheckOut,
  onStartCheckIn,
}: AttendanceSuccessCardProps) {
  const isSummary = 'is_check_out_only' in log;
  const checkOutOnly = isSummary ? log.is_check_out_only : isCheckOutOnlyLog(log);
  const completion: DailyCompletionStatus = isSummary
    ? checkOutOnly
      ? 'check_out_only'
      : log.check_out_at
        ? 'complete'
        : 'check_in_only'
    : getDailyCompletionStatus(log);

  const isCompleted = completion === 'complete';

  const checkInTz = isSummary ? (log.check_in_timezone ?? timezone) : timezone;
  const checkOutTz = isSummary
    ? (log.check_out_timezone ?? checkInTz)
    : timezone;

  const headingTitle =
    justSubmittedAction === 'check_in'
      ? 'Absen Masuk Berhasil'
      : justSubmittedAction === 'check_out'
        ? 'Absen Pulang Berhasil'
        : isCompleted
          ? 'Absensi Hari Ini Lengkap'
          : checkOutOnly
            ? 'Absen Pulang Tercatat'
            : 'Sudah Absen Masuk Hari Ini';

  const fallbackDms = isSummary
    ? null
    : log.check_out_latitude !== null && log.check_out_longitude !== null
      ? formatDecimalToDms(log.check_out_latitude, log.check_out_longitude)
      : log.check_in_latitude !== null && log.check_in_longitude !== null
        ? formatDecimalToDms(log.check_in_latitude, log.check_in_longitude)
        : null;

  const displayDms = dmsCoords ?? fallbackDms;

  return (
    <div className="space-y-4 rounded-2xl border border-[#E5E0D5] bg-white p-4 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-stone-900">
              {headingTitle}
            </h2>
            <p className="text-xs text-stone-500">
              {formatDateId(
                log.check_out_at ?? log.check_in_at,
                log.check_out_at ? checkOutTz : checkInTz
              )}
            </p>
          </div>
        </div>
        <DailyCompletionBadge status={completion} />
      </div>

      {previewDataUrl && (
        <div className="overflow-hidden rounded-xl border border-stone-800 bg-[#141311] p-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewDataUrl}
            alt={`Bukti foto ${employee.full_name}`}
            className="mx-auto aspect-[3/4] w-full max-w-[240px] rounded-lg object-cover"
          />
        </div>
      )}

      <div className="divide-y divide-[#EDE8DD] rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] text-sm">
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-stone-500">Nama</span>
          <span className="font-semibold text-stone-900">
            {employee.full_name}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-stone-500">Jabatan</span>
          <span className="font-medium text-stone-800">{employee.position}</span>
        </div>

        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <span className="text-stone-500">Masuk</span>
          {checkOutOnly ? (
            <span className="text-xs font-medium text-orange-800">
              Tidak Absen Masuk
            </span>
          ) : (
            <span className="font-semibold tabular-nums text-stone-900">
              {formatTimeId(log.check_in_at, checkInTz)}
            </span>
          )}
        </div>

        {log.check_out_at && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <span className="text-stone-500">Pulang</span>
            <span className="font-semibold tabular-nums text-stone-900">
              {formatTimeId(log.check_out_at, checkOutTz)}
            </span>
          </div>
        )}

        {isCompleted && workDurationMinutes !== null && (
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="flex items-center gap-1.5 text-stone-500">
              <Clock className="h-3.5 w-3.5" />
              Durasi Kerja
            </span>
            <span className="font-semibold text-emerald-800">
              {formatWorkDurationId(workDurationMinutes)}
            </span>
          </div>
        )}

        {(locationName || displayDms) && (
          <div className="space-y-0.5 px-3.5 py-2.5">
            <span className="flex items-center gap-1.5 text-xs text-stone-500">
              <MapPin className="h-3.5 w-3.5" />
              Lokasi Tercatat
            </span>
            {locationName && (
              <p className="text-xs font-medium text-stone-900">
                {locationName}
              </p>
            )}
            {displayDms && (
              <p className="font-mono text-[11px] text-stone-600">
                {displayDms}
              </p>
            )}
          </div>
        )}
      </div>

      {completion === 'check_in_only' && onStartCheckOut && (
        <Button
          type="button"
          onClick={onStartCheckOut}
          className="min-h-12 w-full bg-emerald-800 text-base font-semibold text-white hover:bg-emerald-900"
        >
          <LogOut className="mr-2 h-4 w-4" />
          Absen Pulang
        </Button>
      )}

      {completion === 'check_out_only' && onStartCheckIn && (
        <Button
          type="button"
          onClick={onStartCheckIn}
          className="min-h-12 w-full bg-[#181715] text-base font-semibold text-stone-50 hover:bg-stone-800"
        >
          <LogIn className="mr-2 h-4 w-4" />
          Absen Masuk
        </Button>
      )}
    </div>
  );
}
