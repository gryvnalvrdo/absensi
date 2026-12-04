import {
  getLocalDateTimeParts,
  getTimezoneShortLabel,
} from '@/lib/date/timeHelper';
import type { AttendanceActionType } from '@/types/attendance';

export const CHECK_IN_START_SECONDS = 8 * 3600 + 30 * 60; // 08:30:00
export const CHECK_IN_END_SECONDS = 9 * 3600 + 59; // 09:00:59 (menit 09:00 masih diterima)
export const CHECK_IN_GRACE_END_SECONDS = 9 * 3600 + 149; // 09:02:29 (toleransi selesai countdown/upload)
export const CHECK_OUT_START_SECONDS = 17 * 3600; // 17:00:00

export interface ScheduleEvaluationResult {
  allowed: boolean;
  reason: string | null;
  windowLabel: string;
}

export interface ScheduleWindowSnapshot {
  checkInOpen: boolean;
  checkOutOpen: boolean;
  checkInReason: string | null;
  checkOutReason: string | null;
  checkInLabel: string;
  checkOutLabel: string;
}

export function evaluateAttendanceScheduleWindow(
  now: Date,
  actionType: AttendanceActionType,
  timezone: string,
  options?: { allowCheckInSubmitGrace?: boolean }
): ScheduleEvaluationResult {
  const { timeSeconds } = getLocalDateTimeParts(now, timezone);
  const tzLabel = getTimezoneShortLabel(timezone);

  if (actionType === 'check_in') {
    const endLimit = options?.allowCheckInSubmitGrace
      ? CHECK_IN_GRACE_END_SECONDS
      : CHECK_IN_END_SECONDS;

    if (timeSeconds < CHECK_IN_START_SECONDS) {
      return {
        allowed: false,
        reason: `Absen masuk dibuka pukul 08:30 – 09:00 ${tzLabel}. Saat ini belum memasuki jam absen masuk.`,
        windowLabel: '08:30 – 09:00',
      };
    }

    if (timeSeconds > endLimit) {
      return {
        allowed: false,
        reason: `Batas waktu absen masuk (08:30 – 09:00 ${tzLabel}) telah berakhir.`,
        windowLabel: '08:30 – 09:00',
      };
    }

    return {
      allowed: true,
      reason: null,
      windowLabel: '08:30 – 09:00',
    };
  }

  if (timeSeconds < CHECK_OUT_START_SECONDS) {
    return {
      allowed: false,
      reason: `Absen pulang baru dapat dilakukan mulai pukul 17:00 ${tzLabel}.`,
      windowLabel: 'Mulai 17:00',
    };
  }

  return {
    allowed: true,
    reason: null,
    windowLabel: 'Mulai 17:00',
  };
}

export function getScheduleWindowSnapshot(
  now: Date,
  timezone: string
): ScheduleWindowSnapshot {
  const checkIn = evaluateAttendanceScheduleWindow(now, 'check_in', timezone);
  const checkOut = evaluateAttendanceScheduleWindow(
    now,
    'check_out',
    timezone
  );

  return {
    checkInOpen: checkIn.allowed,
    checkOutOpen: checkOut.allowed,
    checkInReason: checkIn.reason,
    checkOutReason: checkOut.reason,
    checkInLabel: checkIn.windowLabel,
    checkOutLabel: checkOut.windowLabel,
  };
}
