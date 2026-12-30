import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import {
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
} from '@/lib/attendance/personName';
import {
  loadAttendancePolicy,
  toPublicSchedulePolicy,
} from '@/lib/attendance/policyStore';
import {
  getScheduleWindowSnapshot,
  resolveAutomaticActionType,
} from '@/lib/attendance/scheduleWindow';
import { recordedLateness } from '@/lib/attendance/recordedLateness';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import {
  calculateWorkDurationMinutes,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import {
  inferIndonesianTimezoneFromCoords,
  resolveIndonesianTimezone,
} from '@/lib/date/timezoneHelper';
import {
  attachDeviceCookie,
  attachEmployeeSessionCookie,
  buildEmployeeSessionTokenForCookie,
  doesStoredTokenMatchCookie,
  getEmployeeSessionCookieFromRequest,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import {
  hashCookieForProof,
  verifyEmployeeSessionToken,
  verifyLocationToken,
} from '@/lib/security/signedProofs';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import {
  fetchAppSettings,
  toPublicOfficeSettings,
} from '@/lib/supabase/settingsHelper';
import type {
  AttendanceLog,
  AttendanceStatusResponse,
  DailyPhase,
  EmployeePublic,
  PublicTodayLogSummary,
} from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const querySchema = z.object({
  employeeId: z.string().uuid('ID anggota tidak valid.'),
  tz: z.string().trim().max(64).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  deviceHash: z.string().trim().max(128).optional(),
  locationToken: z.string().trim().max(1024).optional(),
});

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`status:${ip}`, 60, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan pengecekan status. Tunggu sebentar lalu coba lagi.',
      429,
      { 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawEmployeeId = searchParams.get('employeeId')?.trim();
  const rawTz = searchParams.get('tz')?.trim();
  const rawLat = searchParams.get('lat')?.trim();
  const rawLng = searchParams.get('lng')?.trim();
  const rawLocationToken = request.headers.get('x-location-proof')?.trim();

  const parsed = querySchema.safeParse({
    employeeId: rawEmployeeId || undefined,
    tz: rawTz || undefined,
    lat: rawLat || undefined,
    lng: rawLng || undefined,
    locationToken: rawLocationToken || undefined,
  });

  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Parameter pencarian tidak valid.',
      400,
      NO_STORE
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const [settings, policy] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
    ]);
    const publicSettings = {
      ...toPublicOfficeSettings(settings),
      office_name: policy.companyName,
      schedulePolicy: toPublicSchedulePolicy(policy),
      enforceGeofence: policy.enforceGeofence,
      maxGpsAccuracyMeters: policy.maxGpsAccuracyMeters,
    };
    const now = new Date();
    const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);
    const cookieToCheck = isNew ? null : cookieId;

    const effectiveTimezone = resolveIndonesianTimezone({
      latitude: parsed.data.lat,
      longitude: parsed.data.lng,
      clientTimezone: parsed.data.tz,
      fallbackTimezone: settings.timezone,
    });
    const { dateStr } = getLocalDateTimeParts(now, effectiveTimezone);
    const schedule = getScheduleWindowSnapshot(
      now,
      effectiveTimezone,
      toPublicSchedulePolicy(policy)
    );

    const employeeLookup = await adminClient
      .from('employees')
      .select('id, full_name, position, is_active')
      .eq('id', parsed.data.employeeId)
      .maybeSingle();

    if (employeeLookup.error) {
      return apiError('Gagal memeriksa data anggota.', 500, NO_STORE);
    }

    const employeeRow = employeeLookup.data as {
      id: string;
      full_name: string;
      position: string;
      is_active: boolean;
    } | null;

    if (!employeeRow) {
      const payload: AttendanceStatusResponse = {
        found: false,
        employee: null,
        settings: publicSettings,
        phase: 'needs_check_in',
        completionStatus: 'absent',
        effectiveTimezone,
        actionType: null,
        canSubmit: false,
        blockReason: 'Nama Anda tidak terdaftar dalam daftar absensi aktif.',
        schedule: {
          checkInOpen: schedule.checkInOpen,
          checkOutOpen: schedule.checkOutOpen,
          checkInReason: schedule.checkInReason,
          checkOutReason: schedule.checkOutReason,
          checkInLabel: schedule.checkInLabel,
          checkOutLabel: schedule.checkOutLabel,
          checkInOpensInSeconds: schedule.checkInOpensInSeconds,
          checkOutOpensInSeconds: schedule.checkOutOpensInSeconds,
          checkInWaitText: schedule.checkInWaitText,
          checkOutWaitText: schedule.checkOutWaitText,
        },
        todayLog: null,
        workDurationMinutes: null,
        serverNow: now.toISOString(),
      };
      const res = apiOk(payload, 200, NO_STORE);
      return isNew ? attachDeviceCookie(res, cookieId) : res;
    }

    if (!employeeRow.is_active) {
      return apiError(
        'Akun anggota sedang dinonaktifkan. Hubungi Admin untuk mengaktifkan kembali.',
        403,
        NO_STORE
      );
    }

    const { data: logData, error: logError } = await adminClient
      .from('attendance_logs')
      .select(
        'id, attendance_date, check_in_at, check_in_photo_path, check_in_latitude, check_in_longitude, check_in_device_hash, status, check_in_late_minutes, check_out_at, check_out_latitude, check_out_longitude, check_out_device_hash, anomaly_note'
      )
      .eq('employee_id', employeeRow.id)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (logError) {
      return apiError('Gagal memeriksa status absensi hari ini.', 500, NO_STORE);
    }

    const rawLog = (logData as AttendanceLog | null) ?? null;
    const isTodayLogOwner = Boolean(
      rawLog &&
        cookieToCheck &&
        (doesStoredTokenMatchCookie(rawLog.check_in_device_hash, cookieToCheck) ||
          doesStoredTokenMatchCookie(rawLog.check_out_device_hash, cookieToCheck))
    );
    const empSession = cookieToCheck
      ? verifyEmployeeSessionToken(
          getEmployeeSessionCookieFromRequest(request),
          hashCookieForProof(cookieToCheck)
        )
      : null;
    const isVerifiedSelf =
      isTodayLogOwner || empSession?.employeeId === employeeRow.id;

    const isExemptEmployee = policy.geofenceExemptEmployeeIds.includes(
      employeeRow.id
    );

    const hasValidLocation =
      !policy.enforceGeofence ||
      Boolean(
        parsed.data.locationToken &&
          verifyLocationToken(
            parsed.data.locationToken,
            hashCookieForProof(cookieToCheck)
          )
      );

    if (!isTodayLogOwner && !hasValidLocation && !isExemptEmployee) {
      return apiError(
        'Verifikasi lokasi di area kantor diperlukan untuk mengakses status absensi.',
        403,
        NO_STORE
      );
    }

    const completionStatus = getDailyCompletionStatus(rawLog);
    // Jangan membocorkan status hadir/pulang karyawan Bebas Lokasi kepada pemanggil
    // luar kantor yang belum terverifikasi lewat cookie sesi browser ini (SEC-02).
    const maskUnverifiedExemptState =
      isExemptEmployee && !hasValidLocation && !isVerifiedSelf;
    const visibleCompletionStatus = maskUnverifiedExemptState
      ? 'absent'
      : completionStatus;

    let phase: DailyPhase = 'needs_check_in';
    let actionType: AttendanceStatusResponse['actionType'] = 'check_in';
    let canSubmit = true;
    let blockReason: string | null = null;

    switch (visibleCompletionStatus) {
      case 'complete':
      case 'check_out_only':
        phase = 'completed';
        actionType = null;
        canSubmit = false;
        break;
      case 'check_in_only':
        phase = 'needs_check_out';
        actionType = 'check_out';
        canSubmit = true;
        break;
      case 'absent': {
        const autoAction =
          resolveAutomaticActionType({
            completionStatus: 'absent',
            now,
            timezone: effectiveTimezone,
            policy,
          }) ?? 'check_in';
        actionType = autoAction;
        phase =
          autoAction === 'check_out' ? 'needs_check_out' : 'needs_check_in';
        canSubmit = true;
        break;
      }
    }

    if (canSubmit && actionType === 'check_in' && !schedule.checkInOpen) {
      canSubmit = false;
      blockReason = schedule.checkInReason;
    } else if (canSubmit && actionType === 'check_out' && !schedule.checkOutOpen) {
      canSubmit = false;
      blockReason = schedule.checkOutReason;
    }

    const visibleLog = isVerifiedSelf ? rawLog : null;
    const checkOutOnly = visibleLog ? isCheckOutOnlyLog(visibleLog) : false;
    const checkInTz = visibleLog
      ? inferIndonesianTimezoneFromCoords(
          visibleLog.check_in_latitude,
          visibleLog.check_in_longitude
        )
      : null;
    const checkOutTz = visibleLog
      ? inferIndonesianTimezoneFromCoords(
          visibleLog.check_out_latitude,
          visibleLog.check_out_longitude
        )
      : null;

    const lateness = recordedLateness(visibleLog);

    const todayLogSummary: PublicTodayLogSummary | null = visibleLog
      ? {
          id: visibleLog.id,
          attendance_date: visibleLog.attendance_date,
          check_in_at: visibleLog.check_in_at,
          check_out_at: visibleLog.check_out_at,
          is_check_out_only: checkOutOnly,
          status: visibleLog.status,
          is_late: lateness.isLate,
          late_minutes: lateness.lateMinutes,
          check_in_timezone: checkInTz,
          check_out_timezone: checkOutTz,
        }
      : null;

    const workDurationMinutes =
      completionStatus === 'complete' && visibleLog
        ? calculateWorkDurationMinutes(
            visibleLog.check_in_at,
            visibleLog.check_out_at
          )
        : null;

    const payload: AttendanceStatusResponse = {
      found: true,
      employee: {
        id: employeeRow.id,
        full_name: employeeRow.full_name,
        position: employeeRow.position,
        geofence_exempt: isExemptEmployee,
        needs_position: isEmployeePositionUnset(employeeRow.position),
        needs_full_name: needsEmployeeFullNameInput(
          employeeRow.full_name,
          employeeRow.position
        ),
        session_verified: isVerifiedSelf,
      } satisfies EmployeePublic,
      settings: publicSettings,
      phase,
      completionStatus: visibleCompletionStatus,
      effectiveTimezone,
      actionType,
      canSubmit,
      blockReason,
      schedule: {
        checkInOpen: schedule.checkInOpen,
        checkOutOpen: schedule.checkOutOpen,
        checkInReason: schedule.checkInReason,
        checkOutReason: schedule.checkOutReason,
        checkInLabel: schedule.checkInLabel,
        checkOutLabel: schedule.checkOutLabel,
        checkInOpensInSeconds: schedule.checkInOpensInSeconds,
        checkOutOpensInSeconds: schedule.checkOutOpensInSeconds,
        checkInWaitText: schedule.checkInWaitText,
        checkOutWaitText: schedule.checkOutWaitText,
      },
      todayLog: todayLogSummary,
      workDurationMinutes,
      serverNow: now.toISOString(),
    };

    const res = apiOk(payload, 200, NO_STORE);
    if (isNew) {
      attachDeviceCookie(res, cookieId);
    }
    if (
      isTodayLogOwner &&
      cookieToCheck &&
      empSession?.employeeId !== employeeRow.id
    ) {
      attachEmployeeSessionCookie(
        res,
        buildEmployeeSessionTokenForCookie(employeeRow.id, cookieToCheck)
      );
    }
    return res;
  } catch (err) {
    console.error('GET /api/attendance/status error:', err);
    return apiError('Terjadi kesalahan saat memeriksa status absensi.', 500, NO_STORE);
  }
}
