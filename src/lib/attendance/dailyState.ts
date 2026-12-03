import type { AttendanceLog } from '@/types/attendance';

export type DailyCompletionStatus =
  | 'complete'
  | 'check_in_only'
  | 'check_out_only'
  | 'excused'
  | 'sick'
  | 'absent';

export const CHECK_OUT_ONLY_MARKER = '[Tanpa Absen Masuk]';

/**
 * Mengidentifikasi apakah log hanya berisi absen pulang tanpa absen masuk.
 * Kondisi ini ditandai lewat marker `[Tanpa Absen Masuk]` di `anomaly_note`
 * atau catatan manual pulang tanpa data masuk.
 */
export function isCheckOutOnlyLog(
  log: Pick<
    AttendanceLog,
    | 'status'
    | 'check_in_photo_path'
    | 'check_in_latitude'
    | 'check_out_at'
    | 'anomaly_note'
  > | null
): boolean {
  if (!log || !log.check_out_at) {
    return false;
  }
  if (log.status === 'excused' || log.status === 'sick') {
    return false;
  }
  if (log.anomaly_note?.includes(CHECK_OUT_ONLY_MARKER)) {
    return true;
  }
  return (
    log.status === 'manual_admin' &&
    log.check_in_photo_path === null &&
    log.check_in_latitude === null
  );
}

export function hasActualCheckIn(
  log: Pick<
    AttendanceLog,
    | 'status'
    | 'check_in_photo_path'
    | 'check_in_latitude'
    | 'check_out_at'
    | 'anomaly_note'
  > | null
): boolean {
  if (!log) return false;
  if (log.status === 'excused' || log.status === 'sick') return false;
  return !isCheckOutOnlyLog(log);
}

export function hasActualCheckOut(
  log: Pick<AttendanceLog, 'check_out_at'> | null
): boolean {
  return Boolean(log?.check_out_at);
}

export function getDailyCompletionStatus(
  log: Pick<
    AttendanceLog,
    | 'status'
    | 'check_in_photo_path'
    | 'check_in_latitude'
    | 'check_out_at'
    | 'anomaly_note'
  > | null
): DailyCompletionStatus {
  if (!log) {
    return 'absent';
  }
  if (log.status === 'excused') {
    return 'excused';
  }
  if (log.status === 'sick') {
    return 'sick';
  }
  if (isCheckOutOnlyLog(log)) {
    return 'check_out_only';
  }
  if (log.check_out_at) {
    return 'complete';
  }
  return 'check_in_only';
}
