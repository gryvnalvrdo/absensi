import type { AttendanceLog } from '@/types/attendance';

export type DailyCompletionStatus =
  | 'complete'
  | 'check_in_only'
  | 'check_out_only'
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
    | 'is_check_out_only'
  > | null
): boolean {
  if (!log || !log.check_out_at) {
    return false;
  }
  if (log.is_check_out_only === true) {
    return true;
  }
  if (log.check_in_photo_path !== null || log.check_in_latitude !== null) {
    return false;
  }
  return Boolean(log.anomaly_note?.includes(CHECK_OUT_ONLY_MARKER));
}

export function hasActualCheckIn(
  log: Pick<
    AttendanceLog,
    | 'status'
    | 'check_in_photo_path'
    | 'check_in_latitude'
    | 'check_out_at'
    | 'anomaly_note'
    | 'is_check_out_only'
  > | null
): boolean {
  if (!log) return false;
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
    | 'is_check_out_only'
  > | null
): DailyCompletionStatus {
  if (!log) {
    return 'absent';
  }
  if (isCheckOutOnlyLog(log)) {
    return 'check_out_only';
  }
  if (log.check_out_at) {
    return 'complete';
  }
  return 'check_in_only';
}
