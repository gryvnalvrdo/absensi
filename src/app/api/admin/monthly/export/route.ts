import { NextResponse } from 'next/server';
import { apiError } from '@/lib/apiResponse';
import {
  computeMonthlyRecap,
  formatMonthLabelId,
  generateMonthlyRecapCsv,
  type MonthlyAttendanceLogRow,
} from '@/lib/attendance/monthlyRecap';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAllRows } from '@/lib/supabase/pagination';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import { loadTelegramConfig } from '@/lib/telegram/configStore';
import { shiftIsoDateString } from '@/lib/telegram/security';
import type { EmployeePublic } from '@/types/attendance';

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403
    );
  }

  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const [settings, policy, telegramConfig] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
      loadTelegramConfig(),
    ]);
    const defaultTimezone =
      normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const todayStr = getLocalDateTimeParts(new Date(), defaultTimezone).dateStr;

    const { searchParams } = new URL(request.url);
    const rawMonth = searchParams.get('month')?.trim();
    const month =
      rawMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)
        ? rawMonth
        : todayStr.slice(0, 7);
    const officeFilter = (searchParams.get('office') ?? 'all').trim() || 'all';

    const [yearStr, monthStr] = month.split('-');
    const year = Number.parseInt(yearStr!, 10);
    const monthNum = Number.parseInt(monthStr!, 10);
    const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
    const monthStart = `${month}-01`;
    const monthEnd = `${month}-${String(lastDay).padStart(2, '0')}`;
    const historyFrom = shiftIsoDateString(monthStart, -90);

    const adminClient = createAdminSupabaseClient();
    const [employeesResult, monthLogsResult, historyResult] = await Promise.all([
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
    ]);

    if (employeesResult.error || monthLogsResult.error) {
      return apiError('Gagal mengekspor rekap bulanan.', 500);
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

    const csv = generateMonthlyRecapCsv(result.rows, formatMonthLabelId(month));

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="rekap-bulanan-${month}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    console.error('GET /api/admin/monthly/export error:', err);
    return apiError('Terjadi kesalahan saat mengekspor CSV bulanan.', 500);
  }
}
