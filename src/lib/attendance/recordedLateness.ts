import { isCheckOutOnlyLog } from '@/lib/attendance/dailyState';
import type { AttendanceLog } from '@/types/attendance';

type TimingRow = NonNullable<Parameters<typeof isCheckOutOnlyLog>[0]> &
  Pick<AttendanceLog, 'check_in_late_minutes'>;

export function recordedLateness(log: TimingRow | null) {
  if (!log || isCheckOutOnlyLog(log)) return { isLate: false, lateMinutes: null };
  return { isLate: log.status === 'late', lateMinutes: log.check_in_late_minutes };
}

/** PostgreSQL TIME comes back as HH:MM:SS. Do not substitute today's cutoff. */
export function recordedCutoff(clock: string | null): string | null {
  return clock?.match(/^((?:[01]\d|2[0-3]):[0-5]\d)(?::00)?$/)?.[1] ?? null;
}

export function formatLateMinutes(minutes: number | null | undefined): string {
  return minutes == null ? 'Menit tidak diketahui' : `${minutes} menit`;
}

/** A partial sum is not a total if one recorded late check-in has no minutes. */
export function sumLateMinutes(total: number | null, minutes: number | null): number | null {
  return total === null || minutes === null ? null : total + minutes;
}
