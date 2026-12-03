import { metric } from '@vercel/functions';
import { NextResponse } from 'next/server';
import { apiError } from '@/lib/apiResponse';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { resolveIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { reverseGeocodeLocation } from '@/lib/geo/reverseGeocode';
import { requireAdmin } from '@/lib/security/authGuard';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import { generateAttendanceCsv } from '@/features/admin/utils/csvExporter';
import type { AttendanceLog, EmployeePublic } from '@/types/attendance';

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const settings = await fetchAppSettings();
    const { searchParams } = new URL(request.url);
    const exportTimezone = resolveIndonesianTimezone({
      clientTimezone: searchParams.get('tz'),
      fallbackTimezone: settings.timezone,
    });
    const todayStr = getLocalDateTimeParts(new Date(), exportTimezone).dateStr;

    const rawFrom = searchParams.get('from');
    const rawTo = searchParams.get('to');
    const fromDate =
      rawFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : todayStr;
    const toDate =
      rawTo && /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : fromDate;

    if (fromDate > toDate) {
      return apiError(
        'Tanggal awal tidak boleh lebih besar dari tanggal akhir.',
        400
      );
    }

    const adminClient = createAdminSupabaseClient();
    const [employeesResult, logsResult] = await Promise.all([
      adminClient.from('employees').select('id, full_name, position'),
      adminClient
        .from('attendance_logs')
        .select('*')
        .gte('attendance_date', fromDate)
        .lte('attendance_date', toDate)
        .order('attendance_date', { ascending: true })
        .order('check_in_at', { ascending: true }),
    ]);

    if (employeesResult.error || logsResult.error) {
      return apiError('Gagal mengekspor data absensi.', 500);
    }

    const empMap = new Map<string, EmployeePublic>();
    for (const emp of (employeesResult.data ?? []) as EmployeePublic[]) {
      empMap.set(emp.id, emp);
    }

    const rows = await Promise.all(
      ((logsResult.data ?? []) as AttendanceLog[]).map(async (log) => {
        const [checkInLocationName, checkOutLocationName] = await Promise.all([
          log.check_in_latitude !== null && log.check_in_longitude !== null
            ? reverseGeocodeLocation(
                log.check_in_latitude,
                log.check_in_longitude
              )
            : Promise.resolve(null),
          log.check_out_latitude !== null && log.check_out_longitude !== null
            ? reverseGeocodeLocation(
                log.check_out_latitude,
                log.check_out_longitude
              )
            : Promise.resolve(null),
        ]);

        return {
          log,
          employee: empMap.get(log.employee_id) ?? {
            id: log.employee_id,
            full_name: 'Anggota Terhapus',
            position: '-',
          },
          checkInLocationName,
          checkOutLocationName,
        };
      })
    );

    const csvContent = generateAttendanceCsv(rows, exportTimezone);
    metric('admin.export_csv', 1);

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="rekap-absensi-${fromDate}-sd-${toDate}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('GET /api/admin/export error:', err);
    return apiError('Terjadi kesalahan saat membuat file ekspor CSV.', 500);
  }
}
