import type { DailyCompletionStatus } from '@/lib/attendance/dailyState';
import {
  DEFAULT_ATTENDANCE_POLICY,
  parseClockToSeconds,
  type PublicSchedulePolicy,
} from '@/lib/attendance/policyConfig';
import {
  getLocalDateTimeParts,
  getTimezoneShortLabel,
} from '@/lib/date/timeHelper';
import type { AttendanceActionType } from '@/types/attendance';

export const CHECK_IN_START_SECONDS = 8 * 3600 + 30 * 60; // 08:30:00
export const CHECK_IN_END_SECONDS = 9 * 3600 + 59; // 09:00:59
export const CHECK_IN_GRACE_END_SECONDS = 9 * 3600 + 149; // 09:02:29
export const CHECK_OUT_START_SECONDS = 17 * 3600; // 17:00:00

export interface ScheduleEvaluationResult {
  allowed: boolean;
  reason: string | null;
  windowLabel: string;
  opensInSeconds: number | null;
  waitText: string | null;
}

export interface ScheduleWindowSnapshot {
  checkInOpen: boolean;
  checkOutOpen: boolean;
  checkInReason: string | null;
  checkOutReason: string | null;
  checkInLabel: string;
  checkOutLabel: string;
  checkInOpensInSeconds: number | null;
  checkOutOpensInSeconds: number | null;
  checkInWaitText: string | null;
  checkOutWaitText: string | null;
}

export function formatWaitDurationId(remainingSeconds: number): string {
  const safeSeconds = Math.max(1, remainingSeconds);
  const totalMinutes = Math.max(1, Math.ceil(safeSeconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0 && minutes > 0) {
    return `${hours} jam ${minutes} menit lagi`;
  }
  if (hours > 0) {
    return `${hours} jam lagi`;
  }
  return `${minutes} menit lagi`;
}

export function evaluateCheckInLateness(
  checkInAt: Date | string,
  timezone: string,
  lateAfterTime = DEFAULT_ATTENDANCE_POLICY.lateAfterTime
): { isLate: boolean; lateMinutes: number } {
  const date = typeof checkInAt === 'string' ? new Date(checkInAt) : checkInAt;
  if (Number.isNaN(date.getTime())) {
    return { isLate: false, lateMinutes: 0 };
  }
  const cutoffSec =
    parseClockToSeconds(lateAfterTime) ?? 9 * 3600;
  const { timeSeconds } = getLocalDateTimeParts(date, timezone);
  const lateMinutes = Math.floor((timeSeconds - cutoffSec) / 60);
  if (lateMinutes >= 1) {
    return { isLate: true, lateMinutes };
  }
  return { isLate: false, lateMinutes: 0 };
}

export function isSaturdayDateStr(dateStr: string): boolean {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() === 6;
}

export function buildIsoTimestampInTimezone(
  dateStr: string,
  hhmm: string,
  timezone: string
): string {
  const safeTime = parseClockToSeconds(hhmm) !== null ? hhmm.trim() : '09:00';
  const offset =
    timezone === 'Asia/Jakarta'
      ? '+07:00'
      : timezone === 'Asia/Jayapura'
        ? '+09:00'
        : '+08:00';
  return new Date(`${dateStr}T${safeTime}:00${offset}`).toISOString();
}

function resolveScheduleBounds(policy?: Partial<PublicSchedulePolicy>) {
  const enforce =
    policy?.enforceSchedule ?? DEFAULT_ATTENDANCE_POLICY.enforceSchedule;
  const lockCheckInWindow =
    policy?.lockCheckInWindow ?? DEFAULT_ATTENDANCE_POLICY.lockCheckInWindow;
  const lockCheckOutBeforeStart =
    policy?.lockCheckOutBeforeStart ??
    DEFAULT_ATTENDANCE_POLICY.lockCheckOutBeforeStart;

  const lateAfterTime =
    policy?.lateAfterTime && parseClockToSeconds(policy.lateAfterTime) !== null
      ? policy.lateAfterTime
      : DEFAULT_ATTENDANCE_POLICY.lateAfterTime;

  const checkInStartTime =
    policy?.checkInStartTime &&
    parseClockToSeconds(policy.checkInStartTime) !== null
      ? policy.checkInStartTime
      : DEFAULT_ATTENDANCE_POLICY.checkInStartTime;
  const checkInEndTime =
    policy?.checkInEndTime && parseClockToSeconds(policy.checkInEndTime) !== null
      ? policy.checkInEndTime
      : DEFAULT_ATTENDANCE_POLICY.checkInEndTime;
  const checkOutStartTime =
    policy?.checkOutStartTime &&
    parseClockToSeconds(policy.checkOutStartTime) !== null
      ? policy.checkOutStartTime
      : DEFAULT_ATTENDANCE_POLICY.checkOutStartTime;

  const checkInStartSec =
    parseClockToSeconds(checkInStartTime) ?? CHECK_IN_START_SECONDS;
  const checkInEndBaseSec =
    parseClockToSeconds(checkInEndTime) ?? 9 * 3600;
  const checkInEndSec = checkInEndBaseSec + 59;
  const checkInGraceEndSec = checkInEndBaseSec + 149;
  const checkOutStartSec =
    parseClockToSeconds(checkOutStartTime) ?? CHECK_OUT_START_SECONDS;

  return {
    enforce,
    lockCheckInWindow,
    lockCheckOutBeforeStart,
    lateAfterTime,
    checkInStartTime,
    checkInEndTime,
    checkOutStartTime,
    checkInStartSec,
    checkInEndSec,
    checkInGraceEndSec,
    checkOutStartSec,
  };
}

export function evaluateAttendanceScheduleWindow(
  now: Date,
  actionType: AttendanceActionType,
  timezone: string,
  options?: {
    allowCheckInSubmitGrace?: boolean;
    policy?: Partial<PublicSchedulePolicy>;
  }
): ScheduleEvaluationResult {
  const bounds = resolveScheduleBounds(options?.policy);

  if (!bounds.enforce) {
    return {
      allowed: true,
      reason: null,
      windowLabel: 'Fleksibel',
      opensInSeconds: null,
      waitText: null,
    };
  }

  const { dateStr, timeSeconds } = getLocalDateTimeParts(now, timezone);
  const tzLabel = getTimezoneShortLabel(timezone);

  if (actionType === 'check_in') {
    if (!bounds.lockCheckInWindow) {
      return {
        allowed: true,
        reason: null,
        windowLabel: `Tepat waktu ≤ ${bounds.lateAfterTime}`,
        opensInSeconds: null,
        waitText: null,
      };
    }

    const windowLabel = `${bounds.checkInStartTime} – ${bounds.checkInEndTime}`;
    const endLimit = options?.allowCheckInSubmitGrace
      ? bounds.checkInGraceEndSec
      : bounds.checkInEndSec;

    if (timeSeconds < bounds.checkInStartSec) {
      const remaining = bounds.checkInStartSec - timeSeconds;
      const waitText = formatWaitDurationId(remaining);
      return {
        allowed: false,
        reason: `Absen masuk dibuka pukul ${windowLabel} ${tzLabel} (terbuka dalam ${waitText}).`,
        windowLabel,
        opensInSeconds: remaining,
        waitText,
      };
    }

    if (timeSeconds > endLimit) {
      return {
        allowed: false,
        reason: `Batas waktu absen masuk hari ini (${windowLabel} ${tzLabel}) telah berakhir.`,
        windowLabel,
        opensInSeconds: null,
        waitText: null,
      };
    }

    return {
      allowed: true,
      reason: null,
      windowLabel,
      opensInSeconds: null,
      waitText: null,
    };
  }

  const outLabel = `Mulai ${bounds.checkOutStartTime}`;
  const isSaturday = isSaturdayDateStr(dateStr);
  if (!bounds.lockCheckOutBeforeStart || isSaturday) {
    return {
      allowed: true,
      reason: null,
      windowLabel: isSaturday ? 'Sabtu fleksibel' : 'Fleksibel',
      opensInSeconds: null,
      waitText: null,
    };
  }

  if (timeSeconds < bounds.checkOutStartSec) {
    const remaining = bounds.checkOutStartSec - timeSeconds;
    const waitText = formatWaitDurationId(remaining);
    return {
      allowed: false,
      reason: `Absen pulang baru dapat dilakukan mulai pukul ${bounds.checkOutStartTime} ${tzLabel} (terbuka dalam ${waitText}).`,
      windowLabel: outLabel,
      opensInSeconds: remaining,
      waitText,
    };
  }

  return {
    allowed: true,
    reason: null,
    windowLabel: outLabel,
    opensInSeconds: null,
    waitText: null,
  };
}

export function getScheduleWindowSnapshot(
  now: Date,
  timezone: string,
  policy?: Partial<PublicSchedulePolicy>
): ScheduleWindowSnapshot {
  const checkIn = evaluateAttendanceScheduleWindow(now, 'check_in', timezone, {
    policy,
  });
  const checkOut = evaluateAttendanceScheduleWindow(
    now,
    'check_out',
    timezone,
    { policy }
  );

  return {
    checkInOpen: checkIn.allowed,
    checkOutOpen: checkOut.allowed,
    checkInReason: checkIn.reason,
    checkOutReason: checkOut.reason,
    checkInLabel: checkIn.windowLabel,
    checkOutLabel: checkOut.windowLabel,
    checkInOpensInSeconds: checkIn.opensInSeconds,
    checkOutOpensInSeconds: checkOut.opensInSeconds,
    checkInWaitText: checkIn.waitText,
    checkOutWaitText: checkOut.waitText,
  };
}

/**
 * Menentukan aksi absensi otomatis berdasarkan status harian dan jam saat ini.
 */
export function resolveAutomaticActionType(params: {
  completionStatus: DailyCompletionStatus;
  now: Date;
  timezone: string;
  policy?: Partial<PublicSchedulePolicy>;
}): AttendanceActionType | null {
  switch (params.completionStatus) {
    case 'complete':
    case 'check_out_only':
      return null;
    case 'check_in_only':
      return 'check_out';
    case 'absent': {
      const bounds = resolveScheduleBounds(params.policy);
      const { timeSeconds } = getLocalDateTimeParts(params.now, params.timezone);
      return timeSeconds >= bounds.checkOutStartSec ? 'check_out' : 'check_in';
    }
  }
}
