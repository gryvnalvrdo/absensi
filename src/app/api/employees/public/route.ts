import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import { loadAttendancePolicy, toPublicSchedulePolicy } from '@/lib/attendance/policyStore';
import { recordedLateness } from '@/lib/attendance/recordedLateness';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import {
  calculateWorkDurationMinutes,
  formatTimeId,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import {
  inferIndonesianTimezoneFromCoords,
  normalizeIndonesianTimezone,
} from '@/lib/date/timezoneHelper';
import { getPublicVapidKey } from '@/lib/push/pushStore';
import {
  attachDeviceCookie,
  attachEmployeeSessionCookie,
  resolveOrCreateDeviceCookie,
  resolveVerifiedEmployeeForDevice,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { AttendanceLog } from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503,
      NO_STORE
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`public_init:${ip}`, 60, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.',
      429,
      { ...NO_STORE, 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);

  try {
    const adminClient = createAdminSupabaseClient();
    const [settings, policy, vapidPublicKey, verifiedSession] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
      getPublicVapidKey(),
      isNew ? Promise.resolve(null) : resolveVerifiedEmployeeForDevice(adminClient, request),
    ]);

    let recognizedSession: {
      employee: { id: string; fullName: string; position: string };
      today: {
        date: string;
        completionStatus: string;
        checkInTime: string | null;
        checkOutTime: string | null;
        isLate: boolean;
        lateMinutes: number | null;
        workDurationMinutes: number | null;
        timezone: string;
      };
    } | null = null;

    if (verifiedSession) {
      const defaultTimezone =
        normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
      const todayStr = getLocalDateTimeParts(
        new Date(),
        defaultTimezone
      ).dateStr;
      const { data: todayRowRaw } = await adminClient
        .from('attendance_logs')
        .select(
          'id, employee_id, attendance_date, check_in_at, check_in_photo_path, check_in_latitude, check_in_longitude, status, check_in_late_minutes, check_out_at, check_out_latitude, check_out_longitude, anomaly_note'
        )
        .eq('employee_id', verifiedSession.employee.id)
        .eq('attendance_date', todayStr)
        .maybeSingle();

      const todayRow = (todayRowRaw as AttendanceLog | null) ?? null;
      const completionStatus = getDailyCompletionStatus(todayRow);
      const checkOutOnly = todayRow ? isCheckOutOnlyLog(todayRow) : false;
      const inTz =
        (todayRow
          ? inferIndonesianTimezoneFromCoords(
              todayRow.check_in_latitude,
              todayRow.check_in_longitude
            )
          : null) ?? defaultTimezone;
      const outTz =
        (todayRow
          ? inferIndonesianTimezoneFromCoords(
              todayRow.check_out_latitude,
              todayRow.check_out_longitude
            )
          : null) ?? inTz;
      const lateness = recordedLateness(todayRow);

      recognizedSession = {
        employee: {
          id: verifiedSession.employee.id,
          fullName: verifiedSession.employee.full_name,
          position: verifiedSession.employee.position,
        },
        today: {
          date: todayStr,
          completionStatus,
          checkInTime:
            todayRow && !checkOutOnly
              ? formatTimeId(todayRow.check_in_at, inTz)
              : null,
          checkOutTime: todayRow?.check_out_at
            ? formatTimeId(todayRow.check_out_at, outTz)
            : null,
          isLate: lateness.isLate,
          lateMinutes: lateness.lateMinutes,
          workDurationMinutes:
            todayRow && completionStatus === 'complete'
              ? calculateWorkDurationMinutes(
                  todayRow.check_in_at,
                  todayRow.check_out_at
                )
              : null,
          timezone: outTz,
        },
      };
    }

    const response = apiOk(
      {
        boundEmployee: null,
        recognizedSession,
        settings: {
          office_name: policy.companyName,
          timezone: settings.timezone,
          schedulePolicy: toPublicSchedulePolicy(policy),
          enforceGeofence: policy.enforceGeofence,
          maxGpsAccuracyMeters: policy.maxGpsAccuracyMeters,
          vapidPublicKey: policy.webPushEnabled ? vapidPublicKey : null,
        },
        serverNow: new Date().toISOString(),
      },
      200,
      NO_STORE
    );
    if (isNew) {
      attachDeviceCookie(response, cookieId);
    } else if (verifiedSession?.upgradedToken) {
      attachEmployeeSessionCookie(response, verifiedSession.upgradedToken);
    }
    return response;
  } catch (err) {
    console.error('GET /api/employees/public error:', err);
    return apiError(
      'Terjadi kesalahan saat memuat pengaturan absensi.',
      500,
      NO_STORE
    );
  }
}
