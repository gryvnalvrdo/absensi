import 'server-only';

import {
  computeMonthlyRecap,
  formatMonthLabelId,
  type MonthlyAttendanceLogRow,
  type MonthlyRecapResult,
} from '@/lib/attendance/monthlyRecap';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAllRows } from '@/lib/supabase/pagination';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import { loadTelegramConfig } from '@/lib/telegram/configStore';
import { shiftIsoDateString } from '@/lib/telegram/security';
import type { EmployeePublic } from '@/types/attendance';

interface FirstAttendanceSummary {
  firstAttendanceByEmployee: Record<string, string>;
  earliestDbAttendanceDate: string | null;
}

const FIRST_ATTENDANCE_CACHE_TTL_MS = 60_000;
let cachedFirstAttendance: {
  value: FirstAttendanceSummary;
  expiresAt: number;
} | null = null;
let inFlightFirstAttendance: Promise<FirstAttendanceSummary> | null = null;

export function invalidateFirstAttendanceCache(): void {
  cachedFirstAttendance = null;
}

async function loadFirstAttendanceSummary(
  adminClient: ReturnType<typeof createAdminSupabaseClient>
): Promise<FirstAttendanceSummary> {
  if (
    cachedFirstAttendance &&
    cachedFirstAttendance.expiresAt > Date.now()
  ) {
    return structuredClone(cachedFirstAttendance.value);
  }

  if (inFlightFirstAttendance) {
    return structuredClone(await inFlightFirstAttendance);
  }

  inFlightFirstAttendance = (async (): Promise<FirstAttendanceSummary> => {
    const firstLogsResult = await fetchAllRows<{
      employee_id: string;
      attendance_date: string;
    }>((from, to) =>
      adminClient
        .from('attendance_logs')
        .select('employee_id, attendance_date')
        .order('attendance_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );

    if (firstLogsResult.error) {
      throw new Error('Gagal memuat riwayat awal absensi dari database.');
    }

    const firstAttendanceByEmployee: Record<string, string> = {};
    let earliestDbAttendanceDate: string | null = null;

    for (const row of firstLogsResult.data) {
      if (!row.attendance_date) continue;
      if (
        !earliestDbAttendanceDate ||
        row.attendance_date < earliestDbAttendanceDate
      ) {
        earliestDbAttendanceDate = row.attendance_date;
      }
      const existing = firstAttendanceByEmployee[row.employee_id];
      if (!existing || row.attendance_date < existing) {
        firstAttendanceByEmployee[row.employee_id] = row.attendance_date;
      }
    }

    const summary: FirstAttendanceSummary = {
      firstAttendanceByEmployee,
      earliestDbAttendanceDate,
    };
    cachedFirstAttendance = {
      value: summary,
      expiresAt: Date.now() + FIRST_ATTENDANCE_CACHE_TTL_MS,
    };
    return summary;
  })().finally(() => {
    inFlightFirstAttendance = null;
  });

  return structuredClone(await inFlightFirstAttendance);
}

export async function loadMonthlyRecapForAdmin(params?: {
  rawMonth?: string | null;
  officeFilter?: string | null;
}): Promise<{
  result: MonthlyRecapResult;
  monthLabel: string;
}> {
  const [settings, policy, telegramConfig] = await Promise.all([
    fetchAppSettings(),
    loadAttendancePolicy(),
    loadTelegramConfig(),
  ]);

  const defaultTimezone =
    normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
  const todayStr = getLocalDateTimeParts(new Date(), defaultTimezone).dateStr;

  const rawMonth = params?.rawMonth?.trim();
  const month =
    rawMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)
      ? rawMonth
      : todayStr.slice(0, 7);
  const officeFilter = (params?.officeFilter ?? 'all').trim() || 'all';

  const [yearStr, monthStr] = month.split('-');
  const year = Number.parseInt(yearStr!, 10);
  const monthNum = Number.parseInt(monthStr!, 10);
  const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(lastDay).padStart(2, '0')}`;
  const historyFrom = shiftIsoDateString(monthStart, -90);

  const adminClient = createAdminSupabaseClient();
  const [employeesResult, monthLogsResult, historyResult, firstSummary] =
    await Promise.all([
      fetchAllRows<EmployeePublic & { is_active: boolean }>((from, to) =>
        adminClient
          .from('employees')
          .select('id, full_name, position, is_active')
          .order('full_name', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllRows<MonthlyAttendanceLogRow>((from, to) =>
        adminClient
          .from('attendance_logs')
          .select(
            'employee_id, attendance_date, check_in_at, check_in_photo_path, check_in_latitude, check_in_longitude, status, check_out_at, check_out_latitude, check_out_longitude, anomaly_note'
          )
          .gte('attendance_date', monthStart)
          .lte('attendance_date', monthEnd)
          .order('attendance_date', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      ),
      adminClient
        .from('attendance_logs')
        .select(
          'employee_id, attendance_date, check_in_latitude, check_in_longitude, check_out_latitude, check_out_longitude'
        )
        .gte('attendance_date', historyFrom)
        .lte('attendance_date', monthEnd)
        .or('check_in_latitude.not.is.null,check_out_latitude.not.is.null')
        .order('attendance_date', { ascending: false })
        .limit(2000),
      loadFirstAttendanceSummary(adminClient),
    ]);

  if (employeesResult.error || monthLogsResult.error) {
    throw new Error('Gagal memuat data absensi bulanan dari database.');
  }

  const result = computeMonthlyRecap({
    month,
    todayStr,
    activeDays: telegramConfig.activeDays,
    officeLocations: policy.officeLocations,
    holidays: policy.holidays,
    lateAfterTime: policy.lateAfterTime,
    employees: employeesResult.data,
    monthLogs: monthLogsResult.data,
    firstAttendanceByEmployee: firstSummary.firstAttendanceByEmployee,
    earliestDbAttendanceDate: firstSummary.earliestDbAttendanceDate,
    historyLogs: (historyResult.data ?? []) as Array<{
      employee_id: string;
      check_in_latitude: number | null;
      check_in_longitude: number | null;
      check_out_latitude: number | null;
      check_out_longitude: number | null;
    }>,
    officeFilter,
    defaultTimezone,
  });

  return {
    result,
    monthLabel: formatMonthLabelId(month),
  };
}
