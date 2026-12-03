import {
  calculateWorkDurationMinutes,
  formatTimeId,
  formatWorkDurationId,
} from '@/lib/date/timeHelper';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import type {
  AttendanceLog,
  AttendanceStatus,
  CheckOutStatus,
  EmployeePublic,
} from '@/types/attendance';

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

function translateStatus(status: AttendanceStatus): string {
  switch (status) {
    case 'present':
      return 'Tepat Waktu';
    case 'late':
      return 'Terlambat';
    case 'excused':
      return 'Izin';
    case 'sick':
      return 'Sakit';
    case 'manual_admin':
      return 'Input Manual';
  }
}

function translateCheckOutStatus(status: CheckOutStatus | null): string {
  if (!status) return 'Belum Pulang';
  switch (status) {
    case 'on_time':
      return 'Pulang Tepat Waktu';
    case 'early_leave':
      return 'Pulang Awal';
    case 'manual_admin':
      return 'Pulang Manual';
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
    'Jam Masuk',
    'Status Masuk',
    'Lokasi Masuk',
    'Koordinat Masuk (Derajat)',
    'Jam Pulang',
    'Status Pulang',
    'Lokasi Pulang',
    'Koordinat Pulang (Derajat)',
    'Durasi Kerja',
    'Catatan Anomali',
    'Catatan Admin',
  ];

  const lines: string[] = [headers.map(sanitizeCsvCell).join(',')];

  for (const { log, employee, checkInLocationName, checkOutLocationName } of rows) {
    const isExcusedOrSick = log.status === 'excused' || log.status === 'sick';
    const checkInTime = isExcusedOrSick
      ? '-'
      : formatTimeId(log.check_in_at, timezone, false);
    const checkOutTime = log.check_out_at
      ? formatTimeId(log.check_out_at, timezone, false)
      : '-';
    const durationMin = calculateWorkDurationMinutes(
      log.check_in_at,
      log.check_out_at
    );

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
      checkInTime,
      translateStatus(log.status),
      checkInLocationName ?? (checkInDms !== '-' ? checkInDms : '-'),
      checkInDms,
      checkOutTime,
      isExcusedOrSick ? '-' : translateCheckOutStatus(log.check_out_status),
      checkOutLocationName ?? (checkOutDms !== '-' ? checkOutDms : '-'),
      checkOutDms,
      isExcusedOrSick ? '-' : formatWorkDurationId(durationMin),
      log.anomaly_note ?? '',
      log.admin_note ?? '',
    ];

    lines.push(cells.map(sanitizeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}
