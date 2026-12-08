import { apiError, apiOk } from '@/lib/apiResponse';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { evaluateCheckInLateness } from '@/lib/attendance/scheduleWindow';
import { SIGNED_URL_TTL_SECONDS, STORAGE_BUCKET_NAME } from '@/lib/constants';
import {
  calculateWorkDurationMinutes,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import {
  inferIndonesianTimezoneFromCoords,
  normalizeIndonesianTimezone,
} from '@/lib/date/timezoneHelper';
import { mapWithConcurrency } from '@/lib/concurrency';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import { findNearestOffice } from '@/lib/geo/geofence';
import { reverseGeocodeLocation } from '@/lib/geo/reverseGeocode';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAllRows } from '@/lib/supabase/pagination';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type {
  AdminDailyStats,
  AttendanceLog,
  AttendanceLogWithEmployee,
  DailyAttendanceRow,
  EmployeePublic,
} from '@/types/attendance';

const GEOCODE_CONCURRENCY = 8;

export async function GET(request: Request) {
  // Cookie admin ber-SameSite=Lax ikut terkirim pada navigasi lintas situs;
  // tolak agar situs lain tidak bisa memicu pemuatan log yang mahal.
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
    const defaultTimezone =
      normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const { searchParams } = new URL(request.url);

    const rawDate = searchParams.get('date');
    const dateStr =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getLocalDateTimeParts(new Date(), defaultTimezone).dateStr;

    const search = (searchParams.get('search') ?? '').trim().toLowerCase();
    const statusFilter = searchParams.get('status') ?? 'all';

    const adminClient = createAdminSupabaseClient();

    const [employeesResult, logsResult] = await Promise.all([
      fetchAllRows<EmployeePublic & { is_active: boolean }>((from, to) =>
        adminClient
          .from('employees')
          .select('id, full_name, position, is_active')
          .order('full_name', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllRows<AttendanceLog>((from, to) =>
        adminClient
          .from('attendance_logs')
          .select('*')
          .eq('attendance_date', dateStr)
          .order('updated_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)
      ),
    ]);

    if (employeesResult.error || logsResult.error) {
      return apiError('Gagal memuat data absensi harian.', 500);
    }

    const allEmployees = employeesResult.data;
    const employeeMap = new Map<string, EmployeePublic>();
    const activeEmployees: EmployeePublic[] = [];

    for (const emp of allEmployees) {
      const pub: EmployeePublic = {
        id: emp.id,
        full_name: emp.full_name,
        position: emp.position,
      };
      employeeMap.set(emp.id, pub);
      if (emp.is_active) {
        activeEmployees.push(pub);
      }
    }

    const rawLogs = logsResult.data;

    // Gabungkan seluruh anggota aktif + anggota nonaktif yang memiliki log pada tanggal tersebut (1 baris per anggota)
    const targetEmployees: EmployeePublic[] = [...activeEmployees];
    const activeIdSet = new Set(activeEmployees.map((e) => e.id));
    for (const log of rawLogs) {
      if (!activeIdSet.has(log.employee_id)) {
        targetEmployees.push(
          employeeMap.get(log.employee_id) ?? {
            id: log.employee_id,
            full_name: 'Anggota Nonaktif',
            position: '-',
          }
        );
      }
    }

    // Satu panggilan Storage untuk semua foto hari itu, bukan dua per baris.
    const photoPaths = rawLogs.flatMap((log) =>
      [log.check_in_photo_path, log.check_out_photo_path].filter(
        (path): path is string => Boolean(path)
      )
    );
    const signedUrlByPath = new Map<string, string>();
    if (photoPaths.length > 0) {
      const { data: signedList } = await adminClient.storage
        .from(STORAGE_BUCKET_NAME)
        .createSignedUrls(photoPaths, SIGNED_URL_TTL_SECONDS);
      for (const item of signedList ?? []) {
        if (item.path && item.signedUrl && !item.error) {
          signedUrlByPath.set(item.path, item.signedUrl);
        }
      }
    }

    const enrichedByEmployeeId = new Map<string, AttendanceLogWithEmployee>();
    await mapWithConcurrency(rawLogs, GEOCODE_CONCURRENCY, async (log) => {
      const hasCheckInCoords =
        log.check_in_latitude !== null && log.check_in_longitude !== null;
      const hasCheckOutCoords =
        log.check_out_latitude !== null && log.check_out_longitude !== null;

      const checkInNearest = hasCheckInCoords
        ? findNearestOffice(
            log.check_in_latitude!,
            log.check_in_longitude!,
            policy.officeLocations
          )
        : null;
      const checkOutNearest = hasCheckOutCoords
        ? findNearestOffice(
            log.check_out_latitude!,
            log.check_out_longitude!,
            policy.officeLocations
          )
        : null;

      const checkInOfficeName =
        checkInNearest &&
        checkInNearest.distanceMeters <= checkInNearest.office.radiusMeters * 1.5
          ? `${checkInNearest.office.name} (${checkInNearest.distanceMeters} m)`
          : null;
      const checkOutOfficeName =
        checkOutNearest &&
        checkOutNearest.distanceMeters <= checkOutNearest.office.radiusMeters * 1.5
          ? `${checkOutNearest.office.name} (${checkOutNearest.distanceMeters} m)`
          : null;

      const [checkInLocName, checkOutLocName] = await Promise.all([
        checkInOfficeName
          ? Promise.resolve(checkInOfficeName)
          : hasCheckInCoords
            ? reverseGeocodeLocation(
                log.check_in_latitude!,
                log.check_in_longitude!
              )
            : Promise.resolve(null),
        checkOutOfficeName
          ? Promise.resolve(checkOutOfficeName)
          : hasCheckOutCoords
            ? reverseGeocodeLocation(
                log.check_out_latitude!,
                log.check_out_longitude!
              )
            : Promise.resolve(null),
      ]);

      const checkInTz =
        inferIndonesianTimezoneFromCoords(
          log.check_in_latitude,
          log.check_in_longitude
        ) ?? defaultTimezone;
      const checkOutOnly = isCheckOutOnlyLog(log);
      const lateness =
        !checkOutOnly && log.status !== 'manual_admin'
          ? evaluateCheckInLateness(
              log.check_in_at,
              checkInTz,
              policy.lateAfterTime
            )
          : { isLate: false, lateMinutes: 0 };

      const completion = getDailyCompletionStatus(log);
      enrichedByEmployeeId.set(log.employee_id, {
        ...log,
        employee: employeeMap.get(log.employee_id) ?? {
          id: log.employee_id,
          full_name: 'Anggota Terhapus',
          position: '-',
        },
        check_in_photo_url: log.check_in_photo_path
          ? (signedUrlByPath.get(log.check_in_photo_path) ?? null)
          : null,
        check_out_photo_url: log.check_out_photo_path
          ? (signedUrlByPath.get(log.check_out_photo_path) ?? null)
          : null,
        check_in_location_name: checkInLocName,
        check_out_location_name: checkOutLocName,
        check_in_office_name: checkInOfficeName,
        check_out_office_name: checkOutOfficeName,
        check_in_dms: hasCheckInCoords
          ? formatDecimalToDms(log.check_in_latitude!, log.check_in_longitude!)
          : null,
        check_out_dms: hasCheckOutCoords
          ? formatDecimalToDms(log.check_out_latitude!, log.check_out_longitude!)
          : null,
        work_duration_minutes:
          completion === 'complete'
            ? calculateWorkDurationMinutes(log.check_in_at, log.check_out_at)
            : null,
        is_late:
          !checkOutOnly &&
          log.status !== 'manual_admin' &&
          (log.status === 'late' || lateness.isLate),
        late_minutes: lateness.lateMinutes,
      });
    });

    const allRows: DailyAttendanceRow[] = targetEmployees.map((emp) => {
      const enrichedLog = enrichedByEmployeeId.get(emp.id) ?? null;
      const completionStatus = getDailyCompletionStatus(enrichedLog);
      const checkInTz = enrichedLog
        ? (inferIndonesianTimezoneFromCoords(
            enrichedLog.check_in_latitude,
            enrichedLog.check_in_longitude
          ) ?? defaultTimezone)
        : null;
      const checkOutTz = enrichedLog
        ? (inferIndonesianTimezoneFromCoords(
            enrichedLog.check_out_latitude,
            enrichedLog.check_out_longitude
          ) ??
          checkInTz ??
          defaultTimezone)
        : null;

      return {
        employee: emp,
        attendance_date: dateStr,
        completion_status: completionStatus,
        log: enrichedLog,
        check_in_timezone: checkInTz,
        check_out_timezone: checkOutTz,
      };
    });

    allRows.sort((a, b) => {
      if (a.log && !b.log) return -1;
      if (!a.log && b.log) return 1;
      if (a.log && b.log) {
        const aTime = new Date(a.log.check_out_at ?? a.log.check_in_at).getTime();
        const bTime = new Date(b.log.check_out_at ?? b.log.check_in_at).getTime();
        return bTime - aTime;
      }
      return a.employee.full_name.localeCompare(b.employee.full_name, 'id');
    });

    const stats: AdminDailyStats = {
      totalActiveEmployees: activeEmployees.length,
      completeCount: allRows.filter((r) => r.completion_status === 'complete')
        .length,
      checkInOnlyCount: allRows.filter(
        (r) => r.completion_status === 'check_in_only'
      ).length,
      checkOutOnlyCount: allRows.filter(
        (r) => r.completion_status === 'check_out_only'
      ).length,
      absentCount: allRows.filter((r) => r.completion_status === 'absent')
        .length,
      lateCount: allRows.filter((r) => r.log?.is_late === true).length,
    };

    const filteredRows = allRows.filter((row) => {
      if (search) {
        const matchesSearch =
          row.employee.full_name.toLowerCase().includes(search) ||
          row.employee.position.toLowerCase().includes(search);
        if (!matchesSearch) return false;
      }

      switch (statusFilter) {
        case 'late':
          return row.log?.is_late === true;
        case 'complete':
          return row.completion_status === 'complete';
        case 'check_in_only':
          return row.completion_status === 'check_in_only';
        case 'check_out_only':
          return row.completion_status === 'check_out_only';
        case 'absent':
          return row.completion_status === 'absent';
        default:
          return true;
      }
    });

    return apiOk(
      {
        date: dateStr,
        defaultTimezone,
        stats,
        rows: filteredRows,
      },
      200,
      { 'Cache-Control': 'private, no-store' }
    );
  } catch (err) {
    console.error('GET /api/admin/logs error:', err);
    return apiError('Terjadi kesalahan saat memuat log absensi.', 500);
  }
}
