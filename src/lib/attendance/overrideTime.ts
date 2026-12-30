import { isCheckOutOnlyLog } from '@/lib/attendance/dailyState';
import { parseClockToSeconds } from '@/lib/attendance/policyConfig';
import { recordedCutoff } from '@/lib/attendance/recordedLateness';
import {
  buildIsoTimestampInTimezone,
  evaluateCheckInLateness,
} from '@/lib/attendance/scheduleWindow';
import { formatTimeId } from '@/lib/date/timeHelper';
import { inferIndonesianTimezoneFromCoords } from '@/lib/date/timezoneHelper';
import type {
  AttendanceLog,
  AttendanceStatus,
  CheckOutStatus,
} from '@/types/attendance';

export interface OverrideTimeInput {
  existingLog: Pick<
    AttendanceLog,
    | 'attendance_date'
    | 'check_in_at'
    | 'check_in_photo_path'
    | 'check_in_latitude'
    | 'check_in_longitude'
    | 'status'
    | 'check_out_at'
    | 'check_out_latitude'
    | 'check_out_longitude'
    | 'anomaly_note'
  > & {
    check_out_status?: CheckOutStatus | null;
  };
  checkInTime: string;
  checkOutTime?: string | null;
  /** Cutoff recorded on the original check-in, not the current policy. */
  lateAfterTime: string | null;
  checkOutStartTime?: string | null;
  defaultTimezone: string;
  adminName: string;
  customNote?: string | null;
}

export type OverrideTimeResult =
  | {
      ok: true;
      checkInAt: string;
      checkOutAt: string | null;
      status: AttendanceStatus;
      checkOutStatus: CheckOutStatus | null;
      adminNote: string;
      isLate: boolean;
      lateMinutes: number | null;
      checkInTimezone: string;
      checkOutTimezone: string;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Menghitung pembaruan waktu masuk (dan opsional waktu pulang) oleh Admin,
 * mengevaluasi ulang status terlambat/tepat waktu serta status pulang,
 * dan menyusun jejak catatan audit.
 */
export function computeAttendanceTimeOverride(
  params: OverrideTimeInput
): OverrideTimeResult {
  const {
    existingLog,
    checkInTime,
    checkOutTime,
    lateAfterTime,
    checkOutStartTime,
    defaultTimezone,
    adminName,
    customNote,
  } = params;

  if (isCheckOutOnlyLog(existingLog)) {
    return {
      ok: false,
      error:
        'Log ini hanya berisi absen pulang. Gunakan fitur Absenkan untuk mencatat jam masuk.',
    };
  }

  const cleanCheckIn = checkInTime.trim();
  if (parseClockToSeconds(cleanCheckIn) === null) {
    return {
      ok: false,
      error: 'Format jam masuk harus HH:MM (contoh 08:55).',
    };
  }

  const cleanCheckOut =
    typeof checkOutTime === 'string' && checkOutTime.trim().length > 0
      ? checkOutTime.trim()
      : null;

  if (cleanCheckOut !== null && parseClockToSeconds(cleanCheckOut) === null) {
    return {
      ok: false,
      error: 'Format jam pulang harus HH:MM (contoh 17:00).',
    };
  }

  const checkInTz =
    inferIndonesianTimezoneFromCoords(
      existingLog.check_in_latitude,
      existingLog.check_in_longitude
    ) ?? defaultTimezone;
  const checkOutTz =
    inferIndonesianTimezoneFromCoords(
      existingLog.check_out_latitude,
      existingLog.check_out_longitude
    ) ?? checkInTz;

  const nextCheckInAt = buildIsoTimestampInTimezone(
    existingLog.attendance_date,
    cleanCheckIn,
    checkInTz
  );

  const nextCheckOutAt = cleanCheckOut
    ? buildIsoTimestampInTimezone(
        existingLog.attendance_date,
        cleanCheckOut,
        checkOutTz
      )
    : existingLog.check_out_at;

  if (nextCheckOutAt) {
    const inMs = Date.parse(nextCheckInAt);
    const outMs = Date.parse(nextCheckOutAt);
    if (Number.isFinite(inMs) && Number.isFinite(outMs) && outMs < inMs) {
      return {
        ok: false,
        error: 'Jam masuk tidak boleh lebih lambat dari jam pulang.',
      };
    }
  }

  const cutoff = recordedCutoff(lateAfterTime);
  const lateness = cutoff
    ? evaluateCheckInLateness(nextCheckInAt, checkInTz, cutoff)
    : { isLate: existingLog.status === 'late', lateMinutes: null };

  let nextStatus: AttendanceStatus;
  if (!cutoff) {
    nextStatus = existingLog.status;
  } else if (
    existingLog.status === 'manual_admin' &&
    !existingLog.check_in_photo_path &&
    !lateness.isLate
  ) {
    nextStatus = 'manual_admin';
  } else {
    nextStatus = lateness.isLate ? 'late' : 'present';
  }

  const prevIn = formatTimeId(existingLog.check_in_at, checkInTz, false);
  const safeAdmin = adminName.trim() || 'Admin';
  let note = `Override jam oleh ${safeAdmin}: masuk ${prevIn} → ${cleanCheckIn}`;

  if (cleanCheckOut && existingLog.check_out_at) {
    const prevOut = formatTimeId(existingLog.check_out_at, checkOutTz, false);
    if (prevOut !== cleanCheckOut) {
      note += `, pulang ${prevOut} → ${cleanCheckOut}`;
    }
  } else if (cleanCheckOut && !existingLog.check_out_at) {
    note += `, pulang diset → ${cleanCheckOut}`;
  }

  const trimmedCustom = customNote?.trim();
  if (trimmedCustom) {
    note += ` (${trimmedCustom})`;
  }

  let nextCheckOutStatus: CheckOutStatus | null = null;
  if (nextCheckOutAt) {
    if (cleanCheckOut !== null) {
      const outSec = parseClockToSeconds(cleanCheckOut) ?? 0;
      const startSec =
        parseClockToSeconds(checkOutStartTime ?? '17:00') ?? 17 * 3600;
      nextCheckOutStatus = outSec < startSec ? 'early_leave' : 'manual_admin';
    } else {
      nextCheckOutStatus = existingLog.check_out_status ?? 'manual_admin';
    }
  }

  return {
    ok: true,
    checkInAt: nextCheckInAt,
    checkOutAt: nextCheckOutAt,
    status: nextStatus,
    checkOutStatus: nextCheckOutStatus,
    adminNote: note.slice(0, 300),
    isLate: lateness.isLate,
    lateMinutes: lateness.lateMinutes,
    checkInTimezone: checkInTz,
    checkOutTimezone: checkOutTz,
  };
}
