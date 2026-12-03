import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
  type DailyCompletionStatus,
} from '@/lib/attendance/dailyState';
import {
  calculateWorkDurationMinutes,
  formatTimeId,
  formatWorkDurationId,
} from '@/lib/date/timeHelper';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import type { AttendanceLog, EmployeePublic } from '@/types/attendance';

export interface CsvExportRow {
  log: AttendanceLog;
  employee: EmployeePublic;
  checkInLocationName?: string | null;
  checkOutLocationName?: string | null;
}

const FORMULA_PREFIXES = ['=', '+', '-', '@', '\t', '\r'];

function sanitizeCsvCell(raw: string): string {
  let value = raw;
  if (
    value.length > 0 &&
    FORMULA_PREFIXES.some((prefix) => value.startsWith(prefix))
  ) {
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
    case 'excused':
      return 'Izin';
    case 'sick':
      return 'Sakit';
    case 'absent':
      return 'Belum Absen';
  }
}

export function generateAttendanceCsv(
  rows: CsvExportRow[],
  timezone: string
): string {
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
    'Catatan Anomali',
    'Catatan Admin',
  ];

  const lines: string[] = [headers.map(sanitizeCsvCell).join(',')];

  for (const { log, employee, checkInLocationName, checkOutLocationName } of rows) {
    const completion = getDailyCompletionStatus(log);
    const isExcusedOrSick = completion === 'excused' || completion === 'sick';
    const checkOutOnly = isCheckOutOnlyLog(log);

    const checkInTime =
      isExcusedOrSick || checkOutOnly
        ? '-'
        : formatTimeId(log.check_in_at, timezone, true);
    const checkOutTime = log.check_out_at
      ? formatTimeId(log.check_out_at, timezone, true)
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
      employee.position,
      translateCompletionStatus(completion),
      checkInTime,
      checkInLocationName ?? (checkInDms !== '-' ? checkInDms : '-'),
      checkInDms,
      checkOutTime,
      checkOutLocationName ?? (checkOutDms !== '-' ? checkOutDms : '-'),
      checkOutDms,
      completion === 'complete' ? formatWorkDurationId(durationMin) : '-',
      log.anomaly_note ?? '',
      log.admin_note ?? '',
    ];

    lines.push(cells.map(sanitizeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}
