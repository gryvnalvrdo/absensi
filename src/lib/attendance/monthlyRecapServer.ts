import 'server-only';

import {
  computeMonthlyRecap,
  formatMonthLabelId,
  type MonthlyAttendanceLogRow,
  type MonthlyEmployee,
  type MonthlyRecapResult,
} from '@/lib/attendance/monthlyRecap';
import { resolveEffectiveHolidaysForMonth } from '@/lib/attendance/nationalHolidays';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAllRows } from '@/lib/supabase/pagination';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';

/** @deprecated Retained for older write routes; HR periods are never inferred from logs. */
export function invalidateFirstAttendanceCache(): void {
  // Nothing to invalidate.
}

export async function loadMonthlyRecapForAdmin(params?: {
  rawMonth?: string | null;
  officeFilter?: string | null;
}): Promise<{
  result: MonthlyRecapResult;
  monthLabel: string;
}> {
  const [settings, policy] = await Promise.all([
    fetchAppSettings(),
    loadAttendancePolicy({ strictRead: true }),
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
  const historyFrom = new Date(Date.UTC(year, monthNum - 1, 1 - 90)).toISOString().slice(0, 10);

  const adminClient = createAdminSupabaseClient();
  const [employeesResult, monthLogsResult, historyResult] =
    await Promise.all([
      fetchAllRows<MonthlyEmployee>((from, to) =>
        adminClient
          .from('employees')
          .select('id, full_name, position, is_active, required_start_date')
          .order('full_name', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllRows<MonthlyAttendanceLogRow>((from, to) =>
        adminClient
          .from('attendance_logs')
          .select(
            'employee_id, attendance_date, check_in_at, check_in_photo_path, check_in_latitude, check_in_longitude, status, check_in_late_minutes, check_out_at, check_out_latitude, check_out_longitude, anomaly_note'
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
    ]);

  if (employeesResult.error || monthLogsResult.error || historyResult.error) {
    throw new Error('Gagal memuat data absensi bulanan dari database.');
  }

  const result = computeMonthlyRecap({
    month,
    todayStr,
    officeLocations: policy.officeLocations,
    holidays: resolveEffectiveHolidaysForMonth(month, policy),
    employees: employeesResult.data,
    monthLogs: monthLogsResult.data,
    historyLogs: (historyResult.data ?? []) as Array<{
      employee_id: string;
      check_in_latitude: number | null;
      check_in_longitude: number | null;
      check_out_latitude: number | null;
      check_out_longitude: number | null;
    }>,
    officeFilter,
  });

  return {
    result,
    monthLabel: formatMonthLabelId(month),
  };
}
