'use client';

import { useMemo } from 'react';
import { ArrowRight, Clock, Loader2 } from 'lucide-react';
import { LatenessBadge } from '@/components/shared/StatusBadge';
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
import { formatEmployeePositionLabel } from '@/lib/attendance/personName';
import { parseClockToSeconds } from '@/lib/attendance/policyConfig';
import { recordedCutoff } from '@/lib/attendance/recordedLateness';
import { formatTimeId, getTimezoneShortLabel } from '@/lib/date/timeHelper';
import type { DailyAttendanceRow } from '@/types/attendance';

interface OverrideTimeModalProps {
  target: DailyAttendanceRow | null;
  fallbackTimezone: string;
  checkInTime: string;
  checkOutTime: string;
  note: string;
  submitting: boolean;
  error: string | null;
  onCheckInTimeChange: (value: string) => void;
  onCheckOutTimeChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

/** Subtract `deltaMinutes` from a `HH:MM` clock string, clamped at `00:00`. */
function subtractMinutesFromClock(clock: string, deltaMinutes: number): string {
  const sec = parseClockToSeconds(clock);
  if (sec === null) return clock;
  const totalMinutes = Math.max(0, Math.floor(sec / 60) - deltaMinutes);
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const mm = String(totalMinutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function OverrideTimeModal({
  target,
  fallbackTimezone,
  checkInTime,
  checkOutTime,
  note,
  submitting,
  error,
  onCheckInTimeChange,
  onCheckOutTimeChange,
  onNoteChange,
  onSubmit,
  onClose,
}: OverrideTimeModalProps) {
  const log = target?.log ?? null;
  const lateAfterTime = recordedCutoff(log?.check_in_late_after ?? null);

  const inTimezone = target?.check_in_timezone ?? fallbackTimezone;
  const outTimezone = target?.check_out_timezone ?? inTimezone;
  const tzLabel = getTimezoneShortLabel(inTimezone);
  const outTzLabel = getTimezoneShortLabel(outTimezone);

  const recordedIn = log ? formatTimeId(log.check_in_at, inTimezone, false) : '';
  const hasValidNewIn = parseClockToSeconds(checkInTime) !== null;
  const hasChangedIn =
    Boolean(recordedIn && recordedIn !== '-') &&
    hasValidNewIn &&
    checkInTime.trim() !== recordedIn;

  const overridePreview = useMemo(() => {
    const newSec = parseClockToSeconds(checkInTime);
    const cutoffSec = lateAfterTime ? parseClockToSeconds(lateAfterTime) : null;
    if (newSec === null || cutoffSec === null) return null;
    const lateMinutes = Math.floor((newSec - cutoffSec) / 60);
    if (lateMinutes >= 1) {
      return { isLate: true, lateMinutes };
    }
    return { isLate: false, lateMinutes: 0 };
  }, [lateAfterTime, checkInTime]);

  const quickPresets = useMemo(() => {
    if (!lateAfterTime) return [];
    const minus5 = subtractMinutesFromClock(lateAfterTime, 5);
    const minus15 = subtractMinutesFromClock(lateAfterTime, 15);
    const items = [
      { label: `Tepat Waktu (${lateAfterTime})`, value: lateAfterTime },
      ...(minus5 !== lateAfterTime
        ? [{ label: `-5 menit (${minus5})`, value: minus5 }]
        : []),
      ...(minus15 !== minus5 && minus15 !== lateAfterTime
        ? [{ label: `-15 menit (${minus15})`, value: minus15 }]
        : []),
    ];
    return items;
  }, [lateAfterTime]);

  return (
    <Dialog
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open && !submitting) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[92dvh] gap-0 overflow-y-auto rounded-2xl border border-zinc-200/90 bg-white p-0 shadow-xl sm:max-w-[440px]">
        <form onSubmit={onSubmit} className="flex flex-col">
          <DialogHeader className="border-b border-zinc-100 px-5 pt-5 pb-4 pr-12">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-zinc-50">
                <Clock className="h-4 w-4 text-zinc-700" />
              </div>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-[15px] font-semibold tracking-tight text-zinc-950">
                  Ubah Jam Absen
                </DialogTitle>
                {target && (
                  <DialogDescription className="mt-0.5 truncate text-xs text-zinc-500">
                    {target.employee.full_name} ·{' '}
                    {formatEmployeePositionLabel(target.employee.position)}
                  </DialogDescription>
                )}
              </div>
            </div>
          </DialogHeader>

          {target && log && (
            <div className="space-y-4 px-5 py-4">
              {/* Before -> After Summary Card */}
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-zinc-500">
                    Jam Masuk
                  </span>
                  {lateAfterTime && overridePreview ? (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        overridePreview.isLate
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          overridePreview.isLate
                            ? 'bg-amber-500'
                            : 'bg-emerald-600'
                        }`}
                      />
                      {overridePreview.isLate
                        ? `Terlambat +${overridePreview.lateMinutes}m`
                        : 'Tepat Waktu'}
                    </span>
                  ) : log.is_late ? (
                    <LatenessBadge lateMinutes={log.late_minutes} />
                  ) : null}
                </div>

                <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                  <span
                    className={`text-lg font-semibold tabular-nums ${
                      hasChangedIn
                        ? 'text-zinc-400 line-through'
                        : 'text-zinc-950'
                    }`}
                  >
                    {recordedIn || '-'}
                  </span>
                  {hasChangedIn ? (
                    <>
                      <ArrowRight className="h-4 w-4 shrink-0 self-center text-zinc-400" />
                      <span className="text-lg font-bold tabular-nums text-zinc-950">
                        {checkInTime}
                      </span>
                      <span className="text-xs font-medium text-zinc-400">
                        {tzLabel}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs font-medium text-zinc-400">
                      {tzLabel}
                    </span>
                  )}
                </div>

                {!lateAfterTime && (
                  <p className="mt-2 text-[11px] text-zinc-400">
                    Log lama tidak memiliki batas waktu tersimpan; status
                    terlambat tetap dipertahankan.
                  </p>
                )}
              </div>

              {/* Time Inputs + Quick Presets */}
              <div className="space-y-3">
                <div
                  className={
                    log.check_out_at
                      ? 'grid grid-cols-1 gap-3 sm:grid-cols-2'
                      : 'grid grid-cols-1'
                  }
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label
                        htmlFor="override-checkin-time"
                        className="text-xs font-medium text-zinc-700"
                      >
                        Jam Masuk
                      </Label>
                      <span className="text-[11px] font-medium text-zinc-400">
                        {tzLabel}
                      </span>
                    </div>
                    <Input
                      id="override-checkin-time"
                      type="time"
                      value={checkInTime}
                      onChange={(e) => onCheckInTimeChange(e.target.value)}
                      required
                      className="h-11 rounded-xl border-zinc-200 bg-white px-3.5 text-base font-semibold tabular-nums text-zinc-950 shadow-[0_1px_2px_rgba(16,24,40,0.03)] focus-visible:border-zinc-400 md:text-base"
                    />
                  </div>

                  {log.check_out_at && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label
                          htmlFor="override-checkout-time"
                          className="text-xs font-medium text-zinc-700"
                        >
                          Jam Pulang
                        </Label>
                        <span className="text-[11px] font-medium text-zinc-400">
                          {outTzLabel}
                        </span>
                      </div>
                      <Input
                        id="override-checkout-time"
                        type="time"
                        value={checkOutTime}
                        onChange={(e) => onCheckOutTimeChange(e.target.value)}
                        className="h-11 rounded-xl border-zinc-200 bg-white px-3.5 text-base font-semibold tabular-nums text-zinc-950 shadow-[0_1px_2px_rgba(16,24,40,0.03)] focus-visible:border-zinc-400 md:text-base"
                      />
                    </div>
                  )}
                </div>

                {quickPresets.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {quickPresets.map((preset) => {
                      const active = checkInTime === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => onCheckInTimeChange(preset.value)}
                          className={`inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 ${
                            active
                              ? 'border-zinc-900 bg-zinc-900 text-white'
                              : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Optional Note */}
              <div className="space-y-1.5">
                <Label
                  htmlFor="override-note"
                  className="text-xs font-medium text-zinc-700"
                >
                  Catatan{' '}
                  <span className="font-normal text-zinc-400">(Opsional)</span>
                </Label>
                <Input
                  id="override-note"
                  type="text"
                  maxLength={200}
                  value={note}
                  onChange={(e) => onNoteChange(e.target.value)}
                  placeholder="Tambahkan alasan bila perlu..."
                  className="h-10 rounded-xl border-zinc-200 bg-white px-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus-visible:border-zinc-400"
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                >
                  {error}
                </p>
              )}
            </div>
          )}

          <DialogFooter className="mx-0 mb-0 flex flex-col-reverse gap-2 rounded-b-2xl border-t border-zinc-100 bg-zinc-50/70 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={onClose}
              className="h-10 rounded-xl border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Batal
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="h-10 rounded-xl bg-[#18181B] px-4 text-xs font-semibold text-white shadow-xs hover:bg-zinc-800"
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Menyimpan...
                </>
              ) : (
                'Simpan Jam Baru'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
