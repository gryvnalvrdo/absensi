import { sanitizeCsvCell } from '@/features/admin/utils/csvExporter';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import {
  countWorkingDaysInMonth,
  type OfficeHoliday,
  type OfficeLocation,
} from '@/lib/attendance/policyConfig';
import { evaluateCheckInLateness } from '@/lib/attendance/scheduleWindow';
import {
  calculateWorkDurationMinutes,
  formatWorkDurationId,
} from '@/lib/date/timeHelper';
import { inferIndonesianTimezoneFromCoords } from '@/lib/date/timezoneHelper';
import {
  resolveOfficeForLog,
  type ResolvedLogOffice,
} from '@/lib/geo/geofence';
import type {
  AdminOfficeFilterOption,
  AttendanceLog,
  EmployeePublic,
} from '@/types/attendance';

export type MonthlyAttendanceLogRow = Pick<
  AttendanceLog,
  | 'employee_id'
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
>;

export interface MonthlyEmployeeRow {
  employeeId: string;
  fullName: string;
  position: string;
  isActive: boolean;
  officeId: string | null;
  officeName: string | null;
  firstAttendanceDate: string | null;
  workingDaysElapsed: number;
  presentDays: number;
  completeDays: number;
  onTimeDays: number;
  lateDays: number;
  totalLateMinutes: number;
  missingCheckOutDays: number;
  absentDays: number;
  totalWorkMinutes: number;
  attendanceRatePercent: number;
}

export interface MonthlyRecapSummary {
  totalEmployees: number;
  trackedEmployees: number;
  avgAttendanceRatePercent: number;
  totalPresentDays: number;
  totalLateDays: number;
  totalLateMinutes: number;
  totalMissingCheckOutDays: number;
  totalAbsentDays: number;
}

export interface MonthlyRecapResult {
  month: string;
  currentMonth: string;
  firstRecordedDate: string | null;
  firstRecordedMonth: string | null;
  workingDaysInMonth: number;
  workingDaysElapsed: number;
  holidaysInMonth: OfficeHoliday[];
  selectedOffice: string;
  offices: AdminOfficeFilterOption[];
  summary: MonthlyRecapSummary;
  rows: MonthlyEmployeeRow[];
}

export function formatMonthLabelId(monthStr: string): string {
  const parts = monthStr.split('-').map((v) => Number.parseInt(v, 10));
  if (
    parts.length !== 2 ||
    !Number.isFinite(parts[0]) ||
    !Number.isFinite(parts[1])
  ) {
    return monthStr;
  }
  const dt = new Date(Date.UTC(parts[0]!, parts[1]! - 1, 15));
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function computeMonthlyRecap(params: {
  month: string;
  todayStr: string;
  activeDays: 'all' | 'mon_fri' | 'mon_sat';
  officeLocations: OfficeLocation[];
  holidays: OfficeHoliday[];
  lateAfterTime: string;
  employees: Array<EmployeePublic & { is_active: boolean }>;
  monthLogs: MonthlyAttendanceLogRow[];
  firstAttendanceByEmployee?: Record<string, string>;
  earliestDbAttendanceDate?: string | null;
  historyLogs?: Array<{
    employee_id: string;
    check_in_latitude: number | null;
    check_in_longitude: number | null;
    check_out_latitude: number | null;
    check_out_longitude: number | null;
  }>;
  officeFilter?: string;
  defaultTimezone: string;
}): MonthlyRecapResult {
  const {
    month,
    todayStr,
    activeDays,
    officeLocations,
    holidays,
    lateAfterTime,
    employees,
    monthLogs,
    firstAttendanceByEmployee,
    earliestDbAttendanceDate,
    historyLogs = [],
    officeFilter = 'all',
    defaultTimezone,
  } = params;

  const [yearStr, monthNumStr] = month.split('-');
  const year = Number.parseInt(yearStr ?? '', 10);
  const monthNum = Number.parseInt(monthNumStr ?? '', 10);
  const todayMonth = todayStr.slice(0, 7);
  const lastDay =
    Number.isFinite(year) && Number.isFinite(monthNum)
      ? new Date(Date.UTC(year, monthNum, 0)).getUTCDate()
      : 31;
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(lastDay).padStart(2, '0')}`;

  const upToDateStr =
    month === todayMonth
      ? todayStr
      : month > todayMonth
        ? '0000-00-00'
        : undefined;

  const holidaysInMonth = holidays
    .filter((h) => h.date.startsWith(`${month}-`))
    .sort((a, b) => a.date.localeCompare(b.date));

  const firstAttendanceMap = new Map<string, string>();
  if (firstAttendanceByEmployee) {
    for (const [empId, firstDate] of Object.entries(firstAttendanceByEmployee)) {
      if (firstDate) {
        firstAttendanceMap.set(empId, firstDate);
      }
    }
  }
  for (const log of monthLogs) {
    const prev = firstAttendanceMap.get(log.employee_id);
    if (!prev || log.attendance_date < prev) {
      firstAttendanceMap.set(log.employee_id, log.attendance_date);
    }
  }

  let firstRecordedDate: string | null =
    earliestDbAttendanceDate && earliestDbAttendanceDate.trim().length > 0
      ? earliestDbAttendanceDate.trim()
      : null;
  for (const d of firstAttendanceMap.values()) {
    if (!firstRecordedDate || d < firstRecordedDate) {
      firstRecordedDate = d;
    }
  }
  const firstRecordedMonth = firstRecordedDate
    ? firstRecordedDate.slice(0, 7)
    : null;

  const hasStartedInMonth = Boolean(
    firstRecordedDate && firstRecordedDate <= monthEnd
  );
  const effectiveMonthStart =
    firstRecordedDate && firstRecordedDate > monthStart
      ? firstRecordedDate
      : monthStart;

  const workingDaysInMonth = hasStartedInMonth
    ? countWorkingDaysInMonth(
        year,
        monthNum,
        activeDays,
        holidays,
        undefined,
        effectiveMonthStart
      )
    : 0;
  const workingDaysElapsed = hasStartedInMonth
    ? countWorkingDaysInMonth(
        year,
        monthNum,
        activeDays,
        holidays,
        upToDateStr,
        effectiveMonthStart
      )
    : 0;

  // Kelompokkan log per employee_id
  const logsByEmployee = new Map<string, typeof monthLogs>();
  for (const log of monthLogs) {
    const arr = logsByEmployee.get(log.employee_id) ?? [];
    arr.push(log);
    logsByEmployee.set(log.employee_id, arr);
  }

  // Petakan riwayat kantor dari GPS bulan berjalan -> mundur ke historyLogs
  const officeByEmpId = new Map<string, ResolvedLogOffice>();
  const sortedMonthLogs = [...monthLogs].sort((a, b) =>
    b.attendance_date.localeCompare(a.attendance_date)
  );
  for (const log of sortedMonthLogs) {
    if (officeByEmpId.has(log.employee_id)) continue;
    const resolved = resolveOfficeForLog(log, officeLocations);
    if (resolved) {
      officeByEmpId.set(log.employee_id, resolved);
    }
  }
  for (const hLog of historyLogs) {
    if (officeByEmpId.has(hLog.employee_id)) continue;
    const resolved = resolveOfficeForLog(hLog, officeLocations);
    if (resolved) {
      officeByEmpId.set(hLog.employee_id, resolved);
    }
  }

  // Sertakan seluruh anggota aktif + anggota nonaktif yang punya log bulan tersebut
  const empById = new Map<string, EmployeePublic & { is_active: boolean }>();
  for (const emp of employees) {
    empById.set(emp.id, emp);
  }
  const targetEmployees = employees.filter(
    (emp) => emp.is_active || logsByEmployee.has(emp.id)
  );

  const allRows: MonthlyEmployeeRow[] = targetEmployees.map((emp) => {
    const empLogs = logsByEmployee.get(emp.id) ?? [];
    const uniqueByDate = new Map<string, (typeof monthLogs)[number]>();
    for (const l of empLogs) {
      uniqueByDate.set(l.attendance_date, l);
    }

    let presentDays = 0;
    let completeDays = 0;
    let onTimeDays = 0;
    let lateDays = 0;
    let totalLateMinutes = 0;
    let missingCheckOutDays = 0;
    let totalWorkMinutes = 0;

    for (const log of uniqueByDate.values()) {
      const completion = getDailyCompletionStatus(log);
      if (completion === 'absent') continue;

      presentDays += 1;
      if (completion === 'complete') {
        completeDays += 1;
        const mins = calculateWorkDurationMinutes(
          log.check_in_at,
          log.check_out_at
        );
        if (mins !== null && mins > 0) {
          totalWorkMinutes += mins;
        }
      } else if (completion === 'check_in_only') {
        missingCheckOutDays += 1;
      }

      const checkOutOnly = isCheckOutOnlyLog(log);
      const isManualAdmin = log.status === 'manual_admin' && !checkOutOnly;
      if (!checkOutOnly) {
        if (isManualAdmin) {
          onTimeDays += 1;
        } else {
          const tz =
            inferIndonesianTimezoneFromCoords(
              log.check_in_latitude,
              log.check_in_longitude
            ) ?? defaultTimezone;
          const lateness = evaluateCheckInLateness(
            log.check_in_at,
            tz,
            lateAfterTime
          );
          if (log.status === 'late' || lateness.isLate) {
            lateDays += 1;
            totalLateMinutes += lateness.lateMinutes;
          } else {
            onTimeDays += 1;
          }
        }
      }
    }

    const empFirstDate = firstAttendanceMap.get(emp.id) ?? null;
    const empHasStarted = Boolean(
      empFirstDate &&
        empFirstDate <= monthEnd &&
        (!upToDateStr || empFirstDate <= upToDateStr)
    );
    const empEffectiveStart =
      empFirstDate && empFirstDate > monthStart ? empFirstDate : monthStart;
    const empWorkingDaysElapsed = empHasStarted
      ? countWorkingDaysInMonth(
          year,
          monthNum,
          activeDays,
          holidays,
          upToDateStr,
          empEffectiveStart
        )
      : 0;

    const absentDays = Math.max(0, empWorkingDaysElapsed - presentDays);
    const attendanceRatePercent =
      empWorkingDaysElapsed > 0
        ? Math.min(100, Math.round((presentDays / empWorkingDaysElapsed) * 100))
        : presentDays > 0
          ? 100
          : 0;
    const matchedOffice = officeByEmpId.get(emp.id) ?? null;

    return {
      employeeId: emp.id,
      fullName: emp.full_name,
      position: emp.position,
      isActive: emp.is_active,
      officeId: matchedOffice?.officeId ?? null,
      officeName: matchedOffice?.officeName ?? null,
      firstAttendanceDate: empFirstDate,
      workingDaysElapsed: empWorkingDaysElapsed,
      presentDays,
      completeDays,
      onTimeDays,
      lateDays,
      totalLateMinutes,
      missingCheckOutDays,
      absentDays,
      totalWorkMinutes,
      attendanceRatePercent,
    };
  });

  allRows.sort((a, b) => a.fullName.localeCompare(b.fullName, 'id'));

  const officeCounts = new Map<
    string,
    { totalCount: number; presentCount: number; absentCount: number }
  >();
  let unassigned = { totalCount: 0, presentCount: 0, absentCount: 0 };

  for (const r of allRows) {
    const hasAttendance = r.presentDays > 0;
    if (!r.officeId) {
      unassigned = {
        totalCount: unassigned.totalCount + 1,
        presentCount: unassigned.presentCount + (hasAttendance ? 1 : 0),
        absentCount: unassigned.absentCount + (hasAttendance ? 0 : 1),
      };
      continue;
    }
    const prev = officeCounts.get(r.officeId) ?? {
      totalCount: 0,
      presentCount: 0,
      absentCount: 0,
    };
    officeCounts.set(r.officeId, {
      totalCount: prev.totalCount + 1,
      presentCount: prev.presentCount + (hasAttendance ? 1 : 0),
      absentCount: prev.absentCount + (hasAttendance ? 0 : 1),
    });
  }

  const offices: AdminOfficeFilterOption[] = officeLocations.map((o) => {
    const c = officeCounts.get(o.id) ?? {
      totalCount: 0,
      presentCount: 0,
      absentCount: 0,
    };
    return {
      id: o.id,
      name: o.name,
      totalCount: c.totalCount,
      presentCount: c.presentCount,
      absentCount: c.absentCount,
    };
  });

  if (unassigned.totalCount > 0) {
    offices.push({
      id: 'unassigned',
      name: 'Belum Ada Riwayat Lokasi',
      totalCount: unassigned.totalCount,
      presentCount: unassigned.presentCount,
      absentCount: unassigned.absentCount,
    });
  }

  const validOffice =
    officeFilter === 'all' || offices.some((o) => o.id === officeFilter);
  const selectedOffice = validOffice ? officeFilter : 'all';

  const scopedRows =
    selectedOffice === 'all'
      ? allRows
      : selectedOffice === 'unassigned'
        ? allRows.filter((r) => !r.officeId)
        : allRows.filter((r) => r.officeId === selectedOffice);

  const totalEmployees = scopedRows.length;
  const trackedRows = scopedRows.filter(
    (r) => r.workingDaysElapsed > 0 || r.presentDays > 0
  );
  const trackedEmployees = trackedRows.length;
  const totalPresentDays = scopedRows.reduce((s, r) => s + r.presentDays, 0);
  const totalLateDays = scopedRows.reduce((s, r) => s + r.lateDays, 0);
  const totalLateMinutes = scopedRows.reduce(
    (s, r) => s + r.totalLateMinutes,
    0
  );
  const totalMissingCheckOutDays = scopedRows.reduce(
    (s, r) => s + r.missingCheckOutDays,
    0
  );
  const totalAbsentDays = scopedRows.reduce((s, r) => s + r.absentDays, 0);
  const avgAttendanceRatePercent =
    trackedEmployees > 0
      ? Math.round(
          trackedRows.reduce((s, r) => s + r.attendanceRatePercent, 0) /
            trackedEmployees
        )
      : 0;

  return {
    month,
    currentMonth: todayMonth,
    firstRecordedDate,
    firstRecordedMonth,
    workingDaysInMonth,
    workingDaysElapsed,
    holidaysInMonth,
    selectedOffice,
    offices,
    summary: {
      totalEmployees,
      trackedEmployees,
      avgAttendanceRatePercent,
      totalPresentDays,
      totalLateDays,
      totalLateMinutes,
      totalMissingCheckOutDays,
      totalAbsentDays,
    },
    rows: scopedRows,
  };
}

export function generateMonthlyRecapCsv(
  rows: MonthlyEmployeeRow[],
  monthLabel: string
): string {
  const headers = [
    'Bulan',
    'Nama Anggota',
    'Jabatan',
    'Kantor',
    'Mulai Absen',
    'Hari Kerja',
    'Hadir',
    'Lengkap',
    'Tepat Waktu',
    'Terlambat (Hari)',
    'Total Terlambat (Menit)',
    'Lupa Pulang',
    'Belum/Tidak Absen',
    'Kehadiran (%)',
    'Total Jam Kerja',
  ];

  const lines = [headers.map(sanitizeCsvCell).join(',')];

  for (const row of rows) {
    lines.push(
      [
        monthLabel,
        row.fullName,
        row.position || '-',
        row.officeName ?? 'Belum Ada Riwayat Lokasi',
        row.firstAttendanceDate ?? '-',
        String(row.workingDaysElapsed),
        String(row.presentDays),
        String(row.completeDays),
        String(row.onTimeDays),
        String(row.lateDays),
        String(row.totalLateMinutes),
        String(row.missingCheckOutDays),
        String(row.absentDays),
        `${row.attendanceRatePercent}%`,
        row.totalWorkMinutes > 0
          ? formatWorkDurationId(row.totalWorkMinutes)
          : '0 menit',
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}
