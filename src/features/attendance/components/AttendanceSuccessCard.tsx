'use client';

import { CheckCircle2, Clock, LogIn, LogOut, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  CheckInStatusBadge,
  DailyCompletionBadge,
} from '@/components/shared/StatusBadge';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import {
  formatDateId,
  formatTimeId,
  formatWorkDurationId,
} from '@/lib/date/timeHelper';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import type { AttendanceLog, EmployeePublic } from '@/types/attendance';

interface AttendanceSuccessCardProps {
  employee: EmployeePublic;
  log: AttendanceLog;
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
  const completion = getDailyCompletionStatus(log);
  const checkOutOnly = isCheckOutOnlyLog(log);
  const isCompleted = completion === 'complete';
  const isExcusedOrSick = completion === 'excused' || completion === 'sick';

  const headingTitle =
    justSubmittedAction === 'check_in'
      ? 'Absen Masuk Berhasil'
      : justSubmittedAction === 'check_out'
        ? 'Absen Pulang Berhasil'
        : isExcusedOrSick
          ? 'Status Kehadiran Hari Ini'
          : isCompleted
            ? 'Absensi Hari Ini Lengkap'
            : checkOutOnly
              ? 'Absen Pulang Tercatat'
              : 'Sudah Absen Masuk Hari Ini';

  const fallbackDms =
    log.check_out_latitude !== null && log.check_out_longitude !== null
      ? formatDecimalToDms(log.check_out_latitude, log.check_out_longitude)
      : log.check_in_latitude !== null && log.check_in_longitude !== null
        ? formatDecimalToDms(log.check_in_latitude, log.check_in_longitude)
        : null;

  const displayDms = dmsCoords ?? fallbackDms;

  return (
    <div className="space-y-4 rounded-xl border border-emerald-200 bg-white p-4 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {headingTitle}
            </h2>
            <p className="text-xs text-slate-500">
              {formatDateId(log.check_out_at ?? log.check_in_at, timezone)}
            </p>
          </div>
        </div>
        <DailyCompletionBadge status={completion} />
      </div>

      {previewDataUrl && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewDataUrl}
            alt={`Bukti foto ${employee.full_name}`}
            className="mx-auto aspect-[3/4] w-full max-w-[240px] object-cover"
          />
        </div>
      )}

      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70 text-sm">
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-slate-500">Nama</span>
          <span className="font-semibold text-slate-900">
            {employee.full_name}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-slate-500">Jabatan</span>
          <span className="font-medium text-slate-800">{employee.position}</span>
        </div>

        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <span className="text-slate-500">Masuk</span>
          {checkOutOnly ? (
            <span className="text-xs font-medium text-rose-700">
              Tidak Absen Masuk
            </span>
          ) : isExcusedOrSick ? (
            <CheckInStatusBadge status={log.status} />
          ) : (
            <span className="font-semibold tabular-nums text-slate-900">
              {formatTimeId(log.check_in_at, timezone)}
            </span>
          )}
        </div>

        {!isExcusedOrSick && log.check_out_at && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <span className="text-slate-500">Pulang</span>
            <span className="font-semibold tabular-nums text-slate-900">
              {formatTimeId(log.check_out_at, timezone)}
            </span>
          </div>
        )}

        {isCompleted && workDurationMinutes !== null && (
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="flex items-center gap-1.5 text-slate-500">
              <Clock className="h-3.5 w-3.5" />
              Durasi Kerja
            </span>
            <span className="font-semibold text-blue-800">
              {formatWorkDurationId(workDurationMinutes)}
            </span>
          </div>
        )}

        {(locationName || displayDms) && (
          <div className="space-y-0.5 px-3.5 py-2.5">
            <span className="flex items-center gap-1.5 text-xs text-slate-500">
              <MapPin className="h-3.5 w-3.5" />
              Lokasi Tercatat
            </span>
            {locationName && (
              <p className="text-xs font-medium text-slate-900">
                {locationName}
              </p>
            )}
            {displayDms && (
              <p className="font-mono text-[11px] text-slate-600">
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
          className="min-h-12 w-full bg-emerald-700 text-base font-semibold text-white hover:bg-emerald-800"
        >
          <LogOut className="mr-2 h-4 w-4" />
          Absen Pulang
        </Button>
      )}

      {completion === 'check_out_only' && onStartCheckIn && (
        <Button
          type="button"
          onClick={onStartCheckIn}
          className="min-h-12 w-full bg-blue-700 text-base font-semibold text-white hover:bg-blue-800"
        >
          <LogIn className="mr-2 h-4 w-4" />
          Absen Masuk
        </Button>
      )}
    </div>
  );
}
