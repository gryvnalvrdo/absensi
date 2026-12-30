import { sanitizeCsvCell } from '@/features/admin/utils/csvExporter';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import { hrWorkingDates } from '@/lib/attendance/hrCalendar';
import type { OfficeHoliday, OfficeLocation } from '@/lib/attendance/policyConfig';
import { formatLateMinutes, sumLateMinutes } from '@/lib/attendance/recordedLateness';
import {
  calculateWorkDurationMinutes,
  formatWorkDurationId,
} from '@/lib/date/timeHelper';
import {
  resolveOfficeForLog,
  type ResolvedLogOffice,
} from '@/lib/geo/geofence';
import type {
  AdminOfficeFilterOption,
  AttendanceLog,
  EmployeeAdmin,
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
  | 'check_in_late_minutes'
  | 'check_out_at'
  | 'check_out_latitude'
  | 'check_out_longitude'
  | 'anomaly_note'
>;

export type MonthlyEmployee = Pick<
  EmployeeAdmin,
  'id' | 'full_name' | 'position' | 'office_id' | 'is_active' | 'required_start_date'
>;

export interface MonthlyEmployeeRow {
  employeeId: string;
  fullName: string;
  position: string;
  isActive: boolean;
  officeId: string | null;
  officeName: string | null;
  requiredStartDate: string | null;
  workingDaysElapsed: number | null;
  requiredPresentDays: number | null;
  presentDays: number;
  completeDays: number;
  onTimeDays: number;
  lateDays: number;
  totalLateMinutes: number | null;
  missingCheckOutDays: number;
  absentDays: number | null;
  totalWorkMinutes: number;
  attendanceRatePercent: number | null;
}

export interface MonthlyRecapSummary {
  totalEmployees: number;
  trackedEmployees: number;
  unknownStartEmployees: number;
  avgAttendanceRatePercent: number | null;
  totalPresentDays: number;
  totalLateDays: number;
  totalLateMinutes: number | null;
  totalMissingCheckOutDays: number;
  totalAbsentDays: number | null;
}

export interface MonthlyDailyTrendPoint {
  date: string;
  dayNumber: number;
  onTimeCount: number;
  lateCount: number;
  checkOutOnlyCount: number;
  totalPresent: number;
  isWorkingDay: boolean;
}

export interface MonthlyRecapResult {
  month: string;
  currentMonth: string;
  workingDaysInMonth: number;
  workingDaysElapsed: number;
  holidaysInMonth: OfficeHoliday[];
  selectedOffice: string;
  offices: AdminOfficeFilterOption[];
  summary: MonthlyRecapSummary;
  dailyTrend: MonthlyDailyTrendPoint[];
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
  officeLocations: OfficeLocation[];
  holidays: OfficeHoliday[];
  employees: MonthlyEmployee[];
  monthLogs: MonthlyAttendanceLogRow[];
  historyLogs?: Array<{
    employee_id: string;
    check_in_latitude: number | null;
    check_in_longitude: number | null;
    check_out_latitude: number | null;
    check_out_longitude: number | null;
  }>;
  officeFilter?: string;
}): MonthlyRecapResult {
  const {
    month,
    todayStr,
    officeLocations,
    holidays,
    employees,
    monthLogs,
    historyLogs = [],
    officeFilter = 'all',
  } = params;

  const todayMonth = todayStr.slice(0, 7);

  const holidaysInMonth = holidays
    .filter((h) => h.date.startsWith(`${month}-`))
    .sort((a, b) => a.date.localeCompare(b.date));

  const calendar = hrWorkingDates(month, holidaysInMonth);
  const elapsedDates = calendar.filter((date) => date <= todayStr);

  // Kelompokkan log per employee_id
  const logsByEmployee = new Map<string, typeof monthLogs>();
  for (const log of monthLogs) {
    const arr = logsByEmployee.get(log.employee_id) ?? [];
    arr.push(log);
    logsByEmployee.set(log.employee_id, arr);
  }

  // Prioritaskan penempatan kantor tetap (office_id), lalu riwayat GPS bulan berjalan -> historyLogs
  const officeByEmpId = new Map<
    string,
    Pick<ResolvedLogOffice, 'officeId' | 'officeName'>
  >();
  const officeById = new Map(officeLocations.map((o) => [o.id, o]));
  for (const emp of employees) {
    if (!emp.office_id) continue;
    const assigned = officeById.get(emp.office_id);
    if (assigned) {
      officeByEmpId.set(emp.id, {
        officeId: assigned.id,
        officeName: assigned.name,
      });
    }
  }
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
    let totalLateMinutes: number | null = 0;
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

      if (!isCheckOutOnlyLog(log)) {
        if (log.status === 'late') {
          lateDays += 1;
          totalLateMinutes = sumLateMinutes(totalLateMinutes, log.check_in_late_minutes);
        } else if (log.status === 'present' || log.status === 'manual_admin') {
          onTimeDays += 1;
        }
      }
    }

    const start = emp.required_start_date;
    const requiredDates = start ? elapsedDates.filter((date) => date >= start) : null;
    const absentDays = requiredDates?.filter((date) => !uniqueByDate.has(date)).length ?? null;
    const requiredPresentDays = requiredDates && absentDays !== null
      ? requiredDates.length - absentDays : null;
    const attendanceRatePercent =
      requiredDates?.length && requiredPresentDays !== null
        ? Math.round((requiredPresentDays / requiredDates.length) * 100) : null;
    const matchedOffice = officeByEmpId.get(emp.id) ?? null;

    return {
      employeeId: emp.id,
      fullName: emp.full_name,
      position: emp.position,
      isActive: emp.is_active,
      officeId: matchedOffice?.officeId ?? null,
      officeName: matchedOffice?.officeName ?? null,
      requiredStartDate: start,
      workingDaysElapsed: requiredDates?.length ?? null,
      requiredPresentDays,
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
    const hasAbsence = r.absentDays !== null && r.absentDays > 0;
    if (!r.officeId) {
      unassigned = {
        totalCount: unassigned.totalCount + 1,
        presentCount: unassigned.presentCount + (hasAttendance ? 1 : 0),
        absentCount: unassigned.absentCount + (hasAbsence ? 1 : 0),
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
      absentCount: prev.absentCount + (hasAbsence ? 1 : 0),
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
  const rates = scopedRows.flatMap((r) =>
    r.attendanceRatePercent === null ? [] : [r.attendanceRatePercent]);
  const trackedEmployees = rates.length;
  const knownAbsences = scopedRows.flatMap((r) => r.absentDays === null ? [] : [r.absentDays]);
  const totalPresentDays = scopedRows.reduce((s, r) => s + r.presentDays, 0);
  const totalLateDays = scopedRows.reduce((s, r) => s + r.lateDays, 0);
  const totalLateMinutes = scopedRows.reduce<number | null>(
    (s, r) => sumLateMinutes(s, r.totalLateMinutes),
    0
  );
  const totalMissingCheckOutDays = scopedRows.reduce(
    (s, r) => s + r.missingCheckOutDays,
    0
  );
  const totalAbsentDays = knownAbsences.length ? knownAbsences.reduce((s, d) => s + d, 0) : null;
  const avgAttendanceRatePercent =
    trackedEmployees > 0
      ? Math.round(rates.reduce((s, rate) => s + rate, 0) / trackedEmployees)
      : null;

  const scopedEmployeeIds = new Set(scopedRows.map((r) => r.employeeId));
  const elapsedWorkingSet = new Set(elapsedDates);
  const logsByDateAndEmp = new Map<
    string,
    Map<string, (typeof monthLogs)[number]>
  >();
  for (const log of monthLogs) {
    if (!scopedEmployeeIds.has(log.employee_id)) continue;
    if (log.attendance_date > todayStr) continue;
    const perEmp =
      logsByDateAndEmp.get(log.attendance_date) ??
      new Map<string, (typeof monthLogs)[number]>();
    perEmp.set(log.employee_id, log);
    logsByDateAndEmp.set(log.attendance_date, perEmp);
  }

  const trendDateSet = new Set<string>(elapsedDates);
  for (const [d, empLogs] of logsByDateAndEmp.entries()) {
    for (const log of empLogs.values()) {
      if (getDailyCompletionStatus(log) !== 'absent') {
        trendDateSet.add(d);
        break;
      }
    }
  }

  const sortedTrendDates = Array.from(trendDateSet).sort((a, b) =>
    a.localeCompare(b)
  );
  const dailyTrend: MonthlyDailyTrendPoint[] = sortedTrendDates.map((d) => {
    let onTimeCount = 0;
    let lateCount = 0;
    let checkOutOnlyCount = 0;
    const perEmp = logsByDateAndEmp.get(d);
    if (perEmp) {
      for (const log of perEmp.values()) {
        if (getDailyCompletionStatus(log) === 'absent') continue;
        if (isCheckOutOnlyLog(log)) {
          checkOutOnlyCount += 1;
        } else if (log.status === 'late') {
          lateCount += 1;
        } else {
          onTimeCount += 1;
        }
      }
    }
    return {
      date: d,
      dayNumber: Number.parseInt(d.slice(8, 10), 10) || 0,
      onTimeCount,
      lateCount,
      checkOutOnlyCount,
      totalPresent: onTimeCount + lateCount + checkOutOnlyCount,
      isWorkingDay: elapsedWorkingSet.has(d),
    };
  });

  return {
    month,
    currentMonth: todayMonth,
    workingDaysInMonth: calendar.length,
    workingDaysElapsed: elapsedDates.length,
    holidaysInMonth,
    selectedOffice,
    offices,
    summary: {
      totalEmployees,
      trackedEmployees,
      unknownStartEmployees: totalEmployees - knownAbsences.length,
      avgAttendanceRatePercent,
      totalPresentDays,
      totalLateDays,
      totalLateMinutes,
      totalMissingCheckOutDays,
      totalAbsentDays,
    },
    dailyTrend,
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
    'Mulai Wajib Absen',
    'Hari Wajib',
    'Hadir pada Hari Wajib',
    'Hadir (Semua Tanggal)',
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
        row.requiredStartDate ?? 'Belum ditetapkan',
        String(row.workingDaysElapsed ?? 'Belum ditetapkan'),
        String(row.requiredPresentDays ?? 'Belum ditetapkan'),
        String(row.presentDays),
        String(row.completeDays),
        String(row.onTimeDays),
        String(row.lateDays),
        row.totalLateMinutes === null ? formatLateMinutes(null) : String(row.totalLateMinutes),
        String(row.missingCheckOutDays),
        String(row.absentDays ?? 'Belum ditetapkan'),
        row.attendanceRatePercent !== null ? `${row.attendanceRatePercent}%` :
          row.requiredStartDate ? 'Tidak ada hari wajib' : 'Belum ditetapkan',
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
