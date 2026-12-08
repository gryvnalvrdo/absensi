import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import { formatMonthLabelId } from '@/lib/attendance/monthlyRecap';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { evaluateCheckInLateness } from '@/lib/attendance/scheduleWindow';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import {
  calculateWorkDurationMinutes,
  formatDateId,
  formatTimeId,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import {
  inferIndonesianTimezoneFromCoords,
  normalizeIndonesianTimezone,
} from '@/lib/date/timezoneHelper';
import { resolveOfficeForLog } from '@/lib/geo/geofence';
import {
  findEmployeeBoundToDevice,
  getDeviceCookieFromRequest,
  normalizeClientDeviceHash,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { AttendanceLog } from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

function shiftMonthString(monthStr: string, deltaMonths: number): string {
  const [yStr, mStr] = monthStr.split('-');
  const y = Number.parseInt(yStr ?? '', 10);
  const m = Number.parseInt(mStr ?? '', 10);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthStr;
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 15));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return apiError('Konfigurasi Supabase belum diatur.', 503, NO_STORE);
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`my_history:${ip}`, 30, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan riwayat. Tunggu sebentar.',
      429,
      { ...NO_STORE, 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const clientHash = normalizeClientDeviceHash(
      searchParams.get('deviceHash')?.trim()
    );
    const cookieId = getDeviceCookieFromRequest(request);

    if (!clientHash && !cookieId) {
      return apiError(
        'Perangkat belum terhubung dengan akun karyawan.',
        403,
        NO_STORE
      );
    }

    const adminClient = createAdminSupabaseClient();
    const bound = await findEmployeeBoundToDevice(
      adminClient,
      clientHash,
      cookieId
    );
    if (!bound) {
      return apiError(
        'Riwayat hanya tersedia setelah HP ini terhubung dengan akun Anda.',
        403,
        NO_STORE
      );
    }

    const [settings, policy] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
    ]);
    const defaultTimezone =
      normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const currentMonth = getLocalDateTimeParts(
      new Date(),
      defaultTimezone
    ).dateStr.slice(0, 7);
    const oldestAllowedMonth = shiftMonthString(currentMonth, -6);

    const rawMonth = searchParams.get('month')?.trim();
    let month =
      rawMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)
        ? rawMonth
        : currentMonth;
    if (month > currentMonth) month = currentMonth;
    if (month < oldestAllowedMonth) month = oldestAllowedMonth;

    const [yStr, mStr] = month.split('-');
    const year = Number.parseInt(yStr!, 10);
    const monthNum = Number.parseInt(mStr!, 10);
    const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
    const monthStart = `${month}-01`;
    const monthEnd = `${month}-${String(lastDay).padStart(2, '0')}`;

    const { data: logsRaw, error: logErr } = await adminClient
      .from('attendance_logs')
      .select(
        'id, employee_id, attendance_date, check_in_at, check_in_photo_path, check_in_latitude, check_in_longitude, status, check_out_at, check_out_latitude, check_out_longitude, anomaly_note'
      )
      .eq('employee_id', bound.id)
      .gte('attendance_date', monthStart)
      .lte('attendance_date', monthEnd)
      .order('attendance_date', { ascending: false });

    if (logErr) {
      return apiError('Gagal memuat riwayat absensi pribadi.', 500, NO_STORE);
    }

    let presentDays = 0;
    let completeDays = 0;
    let onTimeDays = 0;
    let lateDays = 0;
    let totalLateMinutes = 0;
    let totalWorkMinutes = 0;

    const logs = ((logsRaw ?? []) as AttendanceLog[]).map((log) => {
      const completionStatus = getDailyCompletionStatus(log);
      const checkOutOnly = isCheckOutOnlyLog(log);
      const isManualAdmin = log.status === 'manual_admin' && !checkOutOnly;
      const inTz =
        inferIndonesianTimezoneFromCoords(
          log.check_in_latitude,
          log.check_in_longitude
        ) ?? defaultTimezone;
      const outTz =
        inferIndonesianTimezoneFromCoords(
          log.check_out_latitude,
          log.check_out_longitude
        ) ?? inTz;

      const lateness =
        !checkOutOnly && !isManualAdmin
          ? evaluateCheckInLateness(log.check_in_at, inTz, policy.lateAfterTime)
          : { isLate: false, lateMinutes: 0 };
      const isLate =
        !checkOutOnly &&
        !isManualAdmin &&
        (log.status === 'late' || lateness.isLate);

      const workDurationMinutes =
        completionStatus === 'complete'
          ? calculateWorkDurationMinutes(log.check_in_at, log.check_out_at)
          : null;

      if (completionStatus !== 'absent') {
        presentDays += 1;
        if (completionStatus === 'complete') {
          completeDays += 1;
          if (workDurationMinutes !== null && workDurationMinutes > 0) {
            totalWorkMinutes += workDurationMinutes;
          }
        }
        if (!checkOutOnly) {
          if (isLate) {
            lateDays += 1;
            totalLateMinutes += lateness.lateMinutes;
          } else {
            onTimeDays += 1;
          }
        }
      }

      const office = resolveOfficeForLog(log, policy.officeLocations);

      return {
        id: log.id,
        attendanceDate: log.attendance_date,
        dateLabel: formatDateId(`${log.attendance_date}T12:00:00Z`, 'UTC'),
        completionStatus,
        checkInTime: checkOutOnly ? null : formatTimeId(log.check_in_at, inTz),
        checkOutTime: log.check_out_at
          ? formatTimeId(log.check_out_at, outTz)
          : null,
        isLate,
        lateMinutes: lateness.lateMinutes,
        isManualAdmin,
        workDurationMinutes,
        officeName: office?.officeName ?? null,
      };
    });

    return apiOk(
      {
        employee: {
          id: bound.id,
          full_name: bound.full_name,
          position: bound.position,
        },
        month,
        currentMonth,
        oldestAllowedMonth,
        monthLabel: formatMonthLabelId(month),
        summary: {
          presentDays,
          completeDays,
          onTimeDays,
          lateDays,
          totalLateMinutes,
          totalWorkMinutes,
        },
        logs,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    console.error('GET /api/attendance/my-history error:', err);
    return apiError('Terjadi kesalahan saat memuat riwayat absensi.', 500, NO_STORE);
  }
}
