import { metric } from '@vercel/functions';
import { NextResponse } from 'next/server';
import { apiError } from '@/lib/apiResponse';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { mapWithConcurrency } from '@/lib/concurrency';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { findNearestOffice } from '@/lib/geo/geofence';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import { reverseGeocodeLocation } from '@/lib/geo/reverseGeocode';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAllRows } from '@/lib/supabase/pagination';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import { generateAttendanceCsv } from '@/features/admin/utils/csvExporter';
import type { AttendanceLog, EmployeePublic } from '@/types/attendance';

const GEOCODE_CONCURRENCY = 4;
const MAX_UNIQUE_GEOCODE_CELLS_PER_EXPORT = 25;

export async function GET(request: Request) {
  // Cookie admin ber-SameSite=Lax ikut terkirim pada navigasi lintas situs;
  // tolak agar situs lain tidak bisa memicu ekspor dan geocoding massal.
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
    const [settings, policy] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
    ]);
    const { searchParams } = new URL(request.url);
    const fallbackTimezone =
      normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const todayStr = getLocalDateTimeParts(new Date(), fallbackTimezone).dateStr;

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

    const fromMs = new Date(`${fromDate}T00:00:00Z`).getTime();
    const toMs = new Date(`${toDate}T00:00:00Z`).getTime();
    const rangeDays = Math.round((toMs - fromMs) / 86_400_000) + 1;
    if (!Number.isFinite(rangeDays) || rangeDays > 93) {
      return apiError(
        'Rentang tanggal ekspor maksimal 93 hari per unduhan.',
        400
      );
    }

    const adminClient = createAdminSupabaseClient();
    const [employeesResult, logsResult] = await Promise.all([
      fetchAllRows<EmployeePublic>((from, to) =>
        adminClient
          .from('employees')
          .select('id, full_name, position')
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllRows<AttendanceLog>((from, to) =>
        adminClient
          .from('attendance_logs')
          .select('*')
          .gte('attendance_date', fromDate)
          .lte('attendance_date', toDate)
          .order('attendance_date', { ascending: true })
          .order('check_in_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      ),
    ]);

    if (employeesResult.error || logsResult.error) {
      return apiError('Gagal mengekspor data absensi.', 500);
    }

    const empMap = new Map<string, EmployeePublic>();
    for (const emp of employeesResult.data) {
      empMap.set(emp.id, emp);
    }

    const resolvedCellPromises = new Map<string, Promise<string>>();
    const resolveExportLocationName = (lat: number, lng: number): Promise<string> => {
      if (request.signal.aborted) {
        return Promise.resolve(formatDecimalToDms(lat, lng));
      }
      const cellKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
      const existing = resolvedCellPromises.get(cellKey);
      if (existing) {
        return existing;
      }
      if (resolvedCellPromises.size >= MAX_UNIQUE_GEOCODE_CELLS_PER_EXPORT) {
        return Promise.resolve(formatDecimalToDms(lat, lng));
      }
      const task = reverseGeocodeLocation(lat, lng);
      resolvedCellPromises.set(cellKey, task);
      return task;
    };

    const rows = await mapWithConcurrency(
      logsResult.data,
      GEOCODE_CONCURRENCY,
      async (log) => {
        const checkInNearest =
          log.check_in_latitude !== null && log.check_in_longitude !== null
            ? findNearestOffice(
                log.check_in_latitude,
                log.check_in_longitude,
                policy.officeLocations
              )
            : null;
        const checkOutNearest =
          log.check_out_latitude !== null && log.check_out_longitude !== null
            ? findNearestOffice(
                log.check_out_latitude,
                log.check_out_longitude,
                policy.officeLocations
              )
            : null;

        const checkInOfficeLabel =
          checkInNearest &&
          checkInNearest.distanceMeters <=
            checkInNearest.office.radiusMeters * 1.5
            ? `${checkInNearest.office.name} (${checkInNearest.distanceMeters} m)`
            : null;
        const checkOutOfficeLabel =
          checkOutNearest &&
          checkOutNearest.distanceMeters <=
            checkOutNearest.office.radiusMeters * 1.5
            ? `${checkOutNearest.office.name} (${checkOutNearest.distanceMeters} m)`
            : null;

        const [checkInLocationName, checkOutLocationName] = await Promise.all([
          checkInOfficeLabel
            ? Promise.resolve(checkInOfficeLabel)
            : log.check_in_latitude !== null && log.check_in_longitude !== null
              ? resolveExportLocationName(
                  log.check_in_latitude,
                  log.check_in_longitude
                )
              : Promise.resolve(null),
          checkOutOfficeLabel
            ? Promise.resolve(checkOutOfficeLabel)
            : log.check_out_latitude !== null && log.check_out_longitude !== null
              ? resolveExportLocationName(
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
      }
    );

    const csvContent = generateAttendanceCsv(rows, fallbackTimezone);
    metric('admin.export_csv', 1);

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="rekap-absensi-${fromDate}-sd-${toDate}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    console.error('GET /api/admin/export error:', err);
    return apiError('Terjadi kesalahan saat membuat file ekspor CSV.', 500);
  }
}
