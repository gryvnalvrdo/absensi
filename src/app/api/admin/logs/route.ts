import { apiError, apiOk } from '@/lib/apiResponse';
import { getDailyCompletionStatus } from '@/lib/attendance/dailyState';
import { fetchLatestEmployeeOffices } from '@/lib/attendance/employeeOfficeHistory';
import { findEffectiveHolidayOnDate } from '@/lib/attendance/nationalHolidays';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { recordedLateness } from '@/lib/attendance/recordedLateness';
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
import {
  findNearestOffice,
  resolveOfficeForLog,
} from '@/lib/geo/geofence';
import { reverseGeocodeLocation } from '@/lib/geo/reverseGeocode';
import { paginateList, parseOptionalPagination } from '@/lib/pagination';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isMissingOfficeIdColumnError } from '@/lib/supabase/employeeOfficeColumn';
import { fetchAllRows } from '@/lib/supabase/pagination';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import { loadTelegramConfig } from '@/lib/telegram/configStore';
import { shiftIsoDateString } from '@/lib/telegram/security';
import type {
  AdminDailyStats,
  AdminOfficeFilterOption,
  AttendanceLog,
  AttendanceLogWithEmployee,
  DailyAttendanceRow,
  EmployeePublic,
} from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const GEOCODE_CONCURRENCY = 2;

export async function GET(request: Request) {
  // Cookie admin ber-SameSite=Lax ikut terkirim pada navigasi lintas situs;
  // tolak agar situs lain tidak bisa memicu pemuatan log yang mahal.
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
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
      loadTelegramConfig().catch(() => null),
    ]);
    const defaultTimezone =
      normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const { searchParams } = new URL(request.url);

    const todayDate = getLocalDateTimeParts(new Date(), defaultTimezone).dateStr;
    const rawDate = searchParams.get('date');
    const dateStr =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayDate;

    const search = (searchParams.get('search') ?? '').trim().toLowerCase();
    const statusFilter = searchParams.get('status') ?? 'all';
    const officeFilter = (searchParams.get('office') ?? 'all').trim() || 'all';
    const paginationParams = parseOptionalPagination(searchParams, 50, 200);
    const historyFromDate = shiftIsoDateString(dateStr, -60);

    const adminClient = createAdminSupabaseClient();

    const fetchEmployeesList = async () => {
      const primary = await fetchAllRows<
        EmployeePublic & { is_active: boolean; office_id?: string | null }
      >((from, to) =>
        adminClient
          .from('employees')
          .select('id, full_name, position, office_id, is_active')
          .order('full_name', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      );
      if (primary.error && isMissingOfficeIdColumnError(primary.error)) {
        return fetchAllRows<
          EmployeePublic & { is_active: boolean; office_id?: string | null }
        >((from, to) =>
          adminClient
            .from('employees')
            .select('id, full_name, position, is_active')
            .order('full_name', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
        );
      }
      return primary;
    };

    const [employeesResult, logsResult, historyOfficesRes] = await Promise.all([
      fetchEmployeesList(),
      fetchAllRows<AttendanceLog>((from, to) =>
        adminClient
          .from('attendance_logs')
          .select('*')
          .eq('attendance_date', dateStr)
          .order('updated_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchLatestEmployeeOffices(
        adminClient,
        historyFromDate,
        dateStr,
        policy.officeLocations
      ),
    ]);

    if (employeesResult.error || logsResult.error) {
      return apiError('Gagal memuat data absensi harian.', 500, NO_STORE);
    }

    const lastKnownOfficeByEmpId = historyOfficesRes.officesByEmpId;
    const allEmployees = employeesResult.data;
    const employeeMap = new Map<string, EmployeePublic>();
    const activeEmployees: EmployeePublic[] = [];

    const officeNameById = new Map(
      policy.officeLocations.map((o) => [o.id, o.name])
    );

    for (const emp of allEmployees) {
      const validOfficeId =
        emp.office_id && officeNameById.has(emp.office_id)
          ? emp.office_id
          : null;
      const pub: EmployeePublic = {
        id: emp.id,
        full_name: emp.full_name,
        position: emp.position,
        office_id: validOfficeId,
      };
      employeeMap.set(emp.id, pub);
      if (emp.is_active) {
        activeEmployees.push(pub);
      }
    }

    const rawLogs = logsResult.data;
    const rawLogByEmployeeId = new Map<string, AttendanceLog>();
    for (const log of rawLogs) {
      rawLogByEmployeeId.set(log.employee_id, log);
    }

    // Gabungkan seluruh anggota aktif + anggota nonaktif yang memiliki log pada tanggal tersebut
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

    // Bangun baris ringan terlebih dahulu agar penandatanganan foto & reverse geocoding
    // hanya dijalankan untuk item pada halaman aktif setelah filter & paginasi (TEK-02).
    const allRows: DailyAttendanceRow[] = targetEmployees.map((emp) => {
      const rawLog = rawLogByEmployeeId.get(emp.id) ?? null;
      const completionStatus = getDailyCompletionStatus(rawLog);
      const checkInTz = rawLog
        ? (inferIndonesianTimezoneFromCoords(
            rawLog.check_in_latitude,
            rawLog.check_in_longitude
          ) ?? defaultTimezone)
        : null;
      const checkOutTz = rawLog
        ? (inferIndonesianTimezoneFromCoords(
            rawLog.check_out_latitude,
            rawLog.check_out_longitude
          ) ??
          checkInTz ??
          defaultTimezone)
        : null;

      const todayResolved = resolveOfficeForLog(rawLog, policy.officeLocations);
      const assignedResolved: { officeId: string; officeName: string } | null =
        !todayResolved && emp.office_id && officeNameById.has(emp.office_id)
          ? {
              officeId: emp.office_id,
              officeName: officeNameById.get(emp.office_id)!,
            }
          : null;
      const historyResolved =
        todayResolved || assignedResolved
          ? null
          : (lastKnownOfficeByEmpId.get(emp.id) ?? null);
      const matchedOffice: { officeId: string; officeName: string } | null =
        todayResolved ?? assignedResolved ?? historyResolved;

      let lightweightLog: AttendanceLogWithEmployee | null = null;
      if (rawLog) {
        const lateness = recordedLateness(rawLog);
        lightweightLog = {
          ...rawLog,
          employee: employeeMap.get(rawLog.employee_id) ?? {
            id: rawLog.employee_id,
            full_name: 'Anggota Terhapus',
            position: '-',
          },
          check_in_photo_url: null,
          check_out_photo_url: null,
          check_in_location_name: null,
          check_out_location_name: null,
          check_in_office_name: null,
          check_out_office_name: null,
          check_in_dms:
            rawLog.check_in_latitude !== null && rawLog.check_in_longitude !== null
              ? formatDecimalToDms(
                  rawLog.check_in_latitude,
                  rawLog.check_in_longitude
                )
              : null,
          check_out_dms:
            rawLog.check_out_latitude !== null && rawLog.check_out_longitude !== null
              ? formatDecimalToDms(
                  rawLog.check_out_latitude,
                  rawLog.check_out_longitude
                )
              : null,
          work_duration_minutes:
            completionStatus === 'complete'
              ? calculateWorkDurationMinutes(rawLog.check_in_at, rawLog.check_out_at)
              : null,
          is_late: lateness.isLate,
          late_minutes: lateness.lateMinutes,
        };
      }

      return {
        employee: emp,
        attendance_date: dateStr,
        completion_status: completionStatus,
        log: lightweightLog,
        check_in_timezone: checkInTz,
        check_out_timezone: checkOutTz,
        office_id: matchedOffice?.officeId ?? null,
        office_name: matchedOffice?.officeName ?? null,
        office_source: todayResolved
          ? 'today_gps'
          : assignedResolved
            ? 'assigned'
            : historyResolved
              ? 'history_gps'
              : null,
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

    const officeCounts = new Map<
      string,
      { totalCount: number; presentCount: number; absentCount: number }
    >();
    let unassignedCount = { totalCount: 0, presentCount: 0, absentCount: 0 };

    for (const row of allRows) {
      const isPresent = row.completion_status !== 'absent';
      if (!row.office_id) {
        unassignedCount = {
          totalCount: unassignedCount.totalCount + 1,
          presentCount: unassignedCount.presentCount + (isPresent ? 1 : 0),
          absentCount: unassignedCount.absentCount + (isPresent ? 0 : 1),
        };
        continue;
      }
      const prev = officeCounts.get(row.office_id) ?? {
        totalCount: 0,
        presentCount: 0,
        absentCount: 0,
      };
      officeCounts.set(row.office_id, {
        totalCount: prev.totalCount + 1,
        presentCount: prev.presentCount + (isPresent ? 1 : 0),
        absentCount: prev.absentCount + (isPresent ? 0 : 1),
      });
    }

    const offices: AdminOfficeFilterOption[] = policy.officeLocations.map(
      (office) => {
        const counts = officeCounts.get(office.id) ?? {
          totalCount: 0,
          presentCount: 0,
          absentCount: 0,
        };
        return {
          id: office.id,
          name: office.name,
          totalCount: counts.totalCount,
          presentCount: counts.presentCount,
          absentCount: counts.absentCount,
        };
      }
    );

    if (unassignedCount.totalCount > 0) {
      offices.push({
        id: 'unassigned',
        name: 'Belum Ada Riwayat Lokasi',
        totalCount: unassignedCount.totalCount,
        presentCount: unassignedCount.presentCount,
        absentCount: unassignedCount.absentCount,
      });
    }

    const validOfficeSelection =
      officeFilter === 'all' ||
      offices.some((opt) => opt.id === officeFilter);
    const effectiveOfficeFilter = validOfficeSelection ? officeFilter : 'all';

    const officeScopedRows =
      effectiveOfficeFilter === 'all'
        ? allRows
        : effectiveOfficeFilter === 'unassigned'
          ? allRows.filter((r) => !r.office_id)
          : allRows.filter((r) => r.office_id === effectiveOfficeFilter);

    const activeScopedCount = officeScopedRows.filter((r) =>
      activeIdSet.has(r.employee.id)
    ).length;

    const stats: AdminDailyStats = {
      totalActiveEmployees:
        effectiveOfficeFilter === 'all'
          ? activeEmployees.length
          : activeScopedCount,
      completeCount: officeScopedRows.filter(
        (r) => r.completion_status === 'complete'
      ).length,
      checkInOnlyCount: officeScopedRows.filter(
        (r) => r.completion_status === 'check_in_only'
      ).length,
      checkOutOnlyCount: officeScopedRows.filter(
        (r) => r.completion_status === 'check_out_only'
      ).length,
      absentCount: officeScopedRows.filter(
        (r) => r.completion_status === 'absent'
      ).length,
      lateCount: officeScopedRows.filter((r) => r.log?.is_late === true).length,
    };

    const filteredRows = officeScopedRows.filter((row) => {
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

    const paginated = paginateList(filteredRows, paginationParams);

    // Sign photo URLs & reverse-geocode ONLY for paginated rows (TEK-02)
    const pagedLogs = paginated.items
      .map((r) => r.log)
      .filter((l): l is AttendanceLogWithEmployee => Boolean(l));

    const photoPaths = pagedLogs.flatMap((log) =>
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

    await mapWithConcurrency(pagedLogs, GEOCODE_CONCURRENCY, async (log) => {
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

      log.check_in_photo_url = log.check_in_photo_path
        ? (signedUrlByPath.get(log.check_in_photo_path) ?? null)
        : null;
      log.check_out_photo_url = log.check_out_photo_path
        ? (signedUrlByPath.get(log.check_out_photo_path) ?? null)
        : null;
      log.check_in_location_name = checkInLocName;
      log.check_out_location_name = checkOutLocName;
      log.check_in_office_name = checkInOfficeName;
      log.check_out_office_name = checkOutOfficeName;
    });

    const pendingTelegramCount = telegramConfig
      ? telegramConfig.recipients.filter((r) => r.status === 'pending').length
      : 0;

    return apiOk(
      {
        date: dateStr,
        todayDate,
        defaultTimezone,
        holiday: findEffectiveHolidayOnDate(dateStr, policy),
        selectedOffice: effectiveOfficeFilter,
        offices,
        stats,
        pendingTelegramCount,
        rows: paginated.items,
        pagination: paginated.pagination,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    console.error('GET /api/admin/logs error:', err);
    return apiError('Terjadi kesalahan saat memuat log absensi.', 500, NO_STORE);
  }
}
