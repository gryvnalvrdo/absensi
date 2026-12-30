'use client';

import { useState } from 'react';
import { CheckCircle2, Clock, LogOut, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DailyCompletionBadge } from '@/components/shared/StatusBadge';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
  type DailyCompletionStatus,
} from '@/lib/attendance/dailyState';
import { formatEmployeePositionLabel } from '@/lib/attendance/personName';
import {
  formatDateId,
  formatTimeId,
  formatWorkDurationId,
  getTimezoneShortLabel,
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
  checkOutOpen?: boolean;
  checkOutWaitText?: string | null;
  checkOutStartTime?: string;
  onStartCheckOut?: () => void;
  onResetIdentity?: () => void;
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
  checkOutOpen = true,
  checkOutWaitText = null,
  checkOutStartTime = '17:00',
  onStartCheckOut,
  onResetIdentity,
}: AttendanceSuccessCardProps) {
  const [confirmCheckOutOpen, setConfirmCheckOutOpen] = useState(false);
  const [photoBroken, setPhotoBroken] = useState(false);
  const isSummary = 'check_in_timezone' in log;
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
    <div className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <div className="animate-check-draw flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-zinc-950">
              {headingTitle}
            </h2>
            <p className="text-xs text-zinc-500">
              {formatDateId(
                log.check_out_at ?? log.check_in_at,
                log.check_out_at ? checkOutTz : checkInTz
              )}
            </p>
          </div>
        </div>
        {completion === 'check_in_only' ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-xs font-medium text-zinc-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Sudah Masuk
          </span>
        ) : (
          <DailyCompletionBadge status={completion} />
        )}
      </div>

      {previewDataUrl && !photoBroken ? (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewDataUrl}
            alt={`Bukti foto ${employee.full_name}`}
            onError={() => setPhotoBroken(true)}
            className="mx-auto max-h-[340px] w-full rounded-lg bg-zinc-950 object-contain"
          />
        </div>
      ) : previewDataUrl && photoBroken ? (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-center text-xs text-zinc-600">
          Foto bukti sudah tersimpan di server, pratinjau tidak dapat dimuat ulang di browser ini.
        </div>
      ) : null}

      <div className="divide-y divide-zinc-200/70 rounded-xl border border-zinc-200/80 bg-zinc-50/70 text-sm">
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-zinc-500">Nama</span>
          <span className="font-semibold text-zinc-950">
            {employee.full_name}
          </span>
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-zinc-500">Jabatan</span>
          <span className="font-medium text-zinc-800">
            {formatEmployeePositionLabel(employee.position, '-')}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <span className="text-zinc-500">Masuk</span>
          {checkOutOnly ? (
            <span className="text-xs font-medium text-orange-700">
              Tidak Absen Masuk
            </span>
          ) : (
            <div className="flex items-center gap-1.5">
              {isSummary && log.is_late ? (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                  Terlambat {log.late_minutes == null ? '(menit tidak diketahui)' : `+${log.late_minutes} mnt`}
                </span>
              ) : isSummary && log.status === 'manual_admin' ? (
                <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700 ring-1 ring-zinc-200">
                  Admin
                </span>
              ) : null}
              <span className="font-semibold tabular-nums text-zinc-950">
                {formatTimeId(log.check_in_at, checkInTz)}
              </span>
            </div>
          )}
        </div>

        {log.check_out_at && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <span className="text-zinc-500">Pulang</span>
            <span className="font-semibold tabular-nums text-zinc-950">
              {formatTimeId(log.check_out_at, checkOutTz)}
            </span>
          </div>
        )}

        {isCompleted && workDurationMinutes !== null && (
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="flex items-center gap-1.5 text-zinc-500">
              <Clock className="h-3.5 w-3.5" />
              Durasi Kerja
            </span>
            <span className="font-semibold text-emerald-700">
              {formatWorkDurationId(workDurationMinutes)}
            </span>
          </div>
        )}

        {(locationName || displayDms) && (
          <div className="space-y-0.5 px-3.5 py-2.5">
            <span className="flex items-center gap-1.5 text-xs text-zinc-500">
              <MapPin className="h-3.5 w-3.5" />
              Lokasi Tercatat
            </span>
            {locationName && (
              <p className="text-xs font-medium text-zinc-900">
                {locationName}
              </p>
            )}
            {displayDms && (
              <p className="text-xs tabular-nums text-zinc-500">
                {displayDms}
              </p>
            )}
          </div>
        )}
      </div>

      {completion === 'check_in_only' && !checkOutOpen && (
        <div className="space-y-1.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs text-zinc-700">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-zinc-950">
              <Clock className="h-4 w-4 shrink-0 text-amber-600" />
              Sudah Absen Masuk
            </span>
            {checkOutWaitText && (
              <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                {checkOutWaitText}
              </span>
            )}
          </div>
          <p className="text-zinc-500">
            Pulang dibuka pukul {checkOutStartTime}{' '}
            {getTimezoneShortLabel(checkOutTz)}.
          </p>
        </div>
      )}

      {completion === 'check_in_only' && checkOutOpen && onStartCheckOut && (
        <>
          <Button
            type="button"
            onClick={() => setConfirmCheckOutOpen(true)}
            className="min-h-12 w-full bg-emerald-700 text-base font-semibold text-white hover:bg-emerald-800"
          >
            <LogOut className="mr-2 h-4 w-4" />
            Lanjut Absen Pulang
          </Button>

          <Dialog
            open={confirmCheckOutOpen}
            onOpenChange={setConfirmCheckOutOpen}
          >
            <DialogContent
              showCloseButton={false}
              className="border-zinc-200 bg-white sm:max-w-sm"
            >
              <DialogHeader>
                <DialogTitle className="text-zinc-950">
                  Lanjut ke absen pulang?
                </DialogTitle>
                <DialogDescription className="text-zinc-500">
                  Anda tercatat absen masuk pukul{' '}
                  {formatTimeId(log.check_in_at, checkInTz)}. Lanjutkan hanya
                  jika Anda memang akan pulang sekarang.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirmCheckOutOpen(false)}
                  className="min-h-11"
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setConfirmCheckOutOpen(false);
                    onStartCheckOut();
                  }}
                  className="min-h-11 bg-emerald-700 font-semibold text-white hover:bg-emerald-800"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  Ya, Lanjutkan
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}

      {completion === 'check_out_only' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
          Absen pulang tercatat tanpa absen masuk. Jika Anda lupa absen masuk,
          hubungi Admin untuk dicatat manual.
        </div>
      )}

      {onResetIdentity && (
        <button
          type="button"
          onClick={onResetIdentity}
          className="w-full py-1 text-center text-xs font-medium text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline"
        >
          Bukan nama Anda? Ganti nama
        </button>
      )}
    </div>
  );
}
