import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
  type DailyCompletionStatus,
} from '@/lib/attendance/dailyState';
import { formatEmployeePositionLabel } from '@/lib/attendance/personName';
import {
  calculateWorkDurationMinutes,
  formatTimeId,
  formatWorkDurationId,
} from '@/lib/date/timeHelper';
import {
  inferIndonesianTimezoneFromCoords,
  normalizeIndonesianTimezone,
} from '@/lib/date/timezoneHelper';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import type { AttendanceLog, EmployeePublic } from '@/types/attendance';

export interface CsvExportRow {
  log: AttendanceLog;
  employee: EmployeePublic;
  checkInLocationName?: string | null;
  checkOutLocationName?: string | null;
}

const FORMULA_TRIGGER_AT_START = /^[=+\-@\t]/;
// Spreadsheet berlokal Indonesia memakai ';' sebagai pemisah, dan sebagian
// parser hanya mengenali tanda kutip di awal field. Nilai seperti
// "Budi;=1+1" lalu terpecah dan menghasilkan sel baru yang diawali '='.
// Netralkan pemicu formula setelah setiap pemisah, bukan hanya di awal sel.
const FORMULA_TRIGGER_AFTER_SEPARATOR = /([;,|\t])(\s*)([=+\-@])/g;

export function sanitizeCsvCell(raw: string): string {
  let value = raw
    .replace(/[\r\n]+/g, ' ')
    .replace(FORMULA_TRIGGER_AFTER_SEPARATOR, "$1$2'$3");
  if (FORMULA_TRIGGER_AT_START.test(value)) {
    value = `'${value}`;
  }
  const escaped = value.replaceAll('"', '""');
  return `"${escaped}"`;
}

function translateCompletionStatus(status: DailyCompletionStatus): string {
  switch (status) {
    case 'complete':
      return 'Lengkap (Masuk & Pulang)';
    case 'check_in_only':
      return 'Masuk Saja (Belum Pulang)';
    case 'check_out_only':
      return 'Pulang Saja (Tanpa Masuk)';
    case 'absent':
      return 'Belum Absen';
  }
}

export function generateAttendanceCsv(
  rows: CsvExportRow[],
  fallbackTimezone: string
): string {
  const safeFallback =
    normalizeIndonesianTimezone(fallbackTimezone) ?? 'Asia/Makassar';

  const headers = [
    'Tanggal',
    'Nama',
    'Jabatan',
    'Status Harian',
    'Jam Masuk',
    'Lokasi Masuk',
    'Koordinat Masuk (Derajat)',
    'Jam Pulang',
    'Lokasi Pulang',
    'Koordinat Pulang (Derajat)',
    'Durasi Kerja',
  ];

  const lines: string[] = [headers.map(sanitizeCsvCell).join(',')];

  for (const { log, employee, checkInLocationName, checkOutLocationName } of rows) {
    const completion = getDailyCompletionStatus(log);
    const checkOutOnly = isCheckOutOnlyLog(log);

    const checkInTz =
      inferIndonesianTimezoneFromCoords(
        log.check_in_latitude,
        log.check_in_longitude
      ) ?? safeFallback;
    const checkOutTz =
      inferIndonesianTimezoneFromCoords(
        log.check_out_latitude,
        log.check_out_longitude
      ) ?? checkInTz;

    const checkInTime = checkOutOnly
      ? '-'
      : formatTimeId(log.check_in_at, checkInTz, true);
    const checkOutTime = log.check_out_at
      ? formatTimeId(log.check_out_at, checkOutTz, true)
      : '-';
    const durationMin =
      completion === 'complete'
        ? calculateWorkDurationMinutes(log.check_in_at, log.check_out_at)
        : null;

    const checkInDms =
      log.check_in_latitude !== null && log.check_in_longitude !== null
        ? formatDecimalToDms(log.check_in_latitude, log.check_in_longitude)
        : '-';
    const checkOutDms =
      log.check_out_latitude !== null && log.check_out_longitude !== null
        ? formatDecimalToDms(log.check_out_latitude, log.check_out_longitude)
        : '-';

    const cells = [
      log.attendance_date,
      employee.full_name,
      formatEmployeePositionLabel(employee.position, '-'),
      translateCompletionStatus(completion),
      checkInTime,
      checkInLocationName ?? (checkInDms !== '-' ? checkInDms : '-'),
      checkInDms,
      checkOutTime,
      checkOutLocationName ?? (checkOutDms !== '-' ? checkOutDms : '-'),
      checkOutDms,
      completion === 'complete' ? formatWorkDurationId(durationMin) : '-',
    ];

    lines.push(cells.map(sanitizeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}
