import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import {
  loadAttendancePolicy,
  toPublicGeofencePolicy,
  toPublicSchedulePolicy,
} from '@/lib/attendance/policyStore';
import {
  evaluateCheckInLateness,
  getScheduleWindowSnapshot,
} from '@/lib/attendance/scheduleWindow';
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
  hasOtherEmployeeDeviceConflict,
  isSameDeviceToken,
  normalizeClientDeviceHash,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { findEmployeeByNormalizedName } from '@/lib/supabase/employeeLookup';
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

const querySchema = z
  .object({
    employeeId: z.string().uuid('ID anggota tidak valid.').optional(),
    fullName: z
      .string()
      .trim()
      .min(2, 'Nama minimal 2 karakter.')
      .max(120)
      .optional(),
    tz: z.string().trim().max(64).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    deviceHash: z.string().trim().max(128).optional(),
  })
  .refine((v) => Boolean(v.employeeId || v.fullName), {
    message: 'Parameter fullName atau employeeId wajib diisi.',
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
  const rawFullName = searchParams.get('fullName')?.trim();
  const rawTz = searchParams.get('tz')?.trim();
  const rawLat = searchParams.get('lat')?.trim();
  const rawLng = searchParams.get('lng')?.trim();
  const rawDeviceHash = searchParams.get('deviceHash')?.trim();

  const parsed = querySchema.safeParse({
    employeeId: rawEmployeeId || undefined,
    fullName: rawFullName || undefined,
    tz: rawTz || undefined,
    lat: rawLat || undefined,
    lng: rawLng || undefined,
    deviceHash: rawDeviceHash || undefined,
  });

  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Parameter pencarian tidak valid.',
      400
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
      geofencePolicy: toPublicGeofencePolicy(policy),
    };
    const now = new Date();
    const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);
    const clientHash = normalizeClientDeviceHash(parsed.data.deviceHash);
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

    const employeeLookup = parsed.data.employeeId
      ? await adminClient
          .from('employees')
          .select('id, full_name, position, is_active')
          .eq('id', parsed.data.employeeId)
          .maybeSingle()
      : await findEmployeeByNormalizedName(adminClient, parsed.data.fullName!);

    if (employeeLookup.error) {
      return apiError('Gagal memeriksa data anggota.', 500);
    }

    const employeeRow = employeeLookup.data;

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
      const res = apiOk(payload);
      return isNew ? attachDeviceCookie(res, cookieId) : res;
    }

    if (!employeeRow.is_active) {
      return apiError(
        'Akun anggota sedang dinonaktifkan. Hubungi Admin untuk mengaktifkan kembali.',
        403
      );
    }

    const { data: logData, error: logError } = await adminClient
      .from('attendance_logs')
      .select(
        'id, attendance_date, check_in_at, check_in_photo_path, check_in_latitude, check_in_longitude, check_in_device_hash, status, check_out_at, check_out_latitude, check_out_longitude, check_out_device_hash, anomaly_note'
      )
      .eq('employee_id', employeeRow.id)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (logError) {
      return apiError('Gagal memeriksa status absensi hari ini.', 500);
    }

    const rawLog = (logData as AttendanceLog | null) ?? null;
    const completionStatus = getDailyCompletionStatus(rawLog);

    let phase: DailyPhase = 'needs_check_in';
    let actionType: AttendanceStatusResponse['actionType'] = 'check_in';
    let canSubmit = true;
    let blockReason: string | null = null;

    switch (completionStatus) {
      case 'complete':
        phase = 'completed';
        actionType = null;
        canSubmit = false;
        break;
      case 'check_in_only':
        phase = 'needs_check_out';
        actionType = 'check_out';
        canSubmit = true;
        break;
      case 'check_out_only':
      case 'absent':
        phase = 'needs_check_in';
        actionType = 'check_in';
        canSubmit = true;
        break;
    }

    if (
      canSubmit &&
      policy.enforceSingleDevicePerDay &&
      (clientHash || cookieToCheck)
    ) {
      const deviceUsedByOther = await hasOtherEmployeeDeviceConflict(
        adminClient,
        dateStr,
        employeeRow.id as string,
        clientHash,
        cookieToCheck
      );

      if (deviceUsedByOther) {
        canSubmit = false;
        blockReason =
          'Perangkat ini sudah digunakan untuk absensi anggota lain hari ini. Satu perangkat hanya dapat digunakan oleh 1 anggota per hari untuk mencegah titip absen.';
      } else if (
        completionStatus === 'check_in_only' &&
        rawLog?.check_in_device_hash &&
        !isSameDeviceToken(
          rawLog.check_in_device_hash,
          clientHash,
          cookieToCheck
        )
      ) {
        canSubmit = false;
        blockReason =
          'Absen pulang harus menggunakan perangkat dan browser yang sama dengan saat absen masuk hari ini.';
      } else if (
        completionStatus === 'check_out_only' &&
        rawLog?.check_out_device_hash &&
        !isSameDeviceToken(
          rawLog.check_out_device_hash,
          clientHash,
          cookieToCheck
        )
      ) {
        canSubmit = false;
        blockReason =
          'Absen masuk harus menggunakan perangkat dan browser yang sama dengan saat absen pulang hari ini.';
      }
    }

    if (canSubmit && actionType === 'check_in' && !schedule.checkInOpen) {
      canSubmit = false;
      blockReason = schedule.checkInReason;
    } else if (canSubmit && actionType === 'check_out' && !schedule.checkOutOpen) {
      canSubmit = false;
      blockReason = schedule.checkOutReason;
    }

    const checkOutOnly = rawLog ? isCheckOutOnlyLog(rawLog) : false;
    const checkInTz = rawLog
      ? inferIndonesianTimezoneFromCoords(
          rawLog.check_in_latitude,
          rawLog.check_in_longitude
        )
      : null;
    const checkOutTz = rawLog
      ? inferIndonesianTimezoneFromCoords(
          rawLog.check_out_latitude,
          rawLog.check_out_longitude
        )
      : null;

    const lateness =
      rawLog && !checkOutOnly && rawLog.status !== 'manual_admin'
        ? evaluateCheckInLateness(
            rawLog.check_in_at,
            checkInTz ?? effectiveTimezone,
            policy.lateAfterTime
          )
        : { isLate: false, lateMinutes: 0 };

    const todayLogSummary: PublicTodayLogSummary | null = rawLog
      ? {
          id: rawLog.id,
          attendance_date: rawLog.attendance_date,
          check_in_at: rawLog.check_in_at,
          check_out_at: rawLog.check_out_at,
          is_check_out_only: checkOutOnly,
          status: rawLog.status,
          is_late:
            !checkOutOnly &&
            rawLog.status !== 'manual_admin' &&
            (rawLog.status === 'late' || lateness.isLate),
          late_minutes: lateness.lateMinutes,
          check_in_timezone: checkInTz,
          check_out_timezone: checkOutTz,
        }
      : null;

    const workDurationMinutes =
      completionStatus === 'complete' && rawLog
        ? calculateWorkDurationMinutes(rawLog.check_in_at, rawLog.check_out_at)
        : null;

    const payload: AttendanceStatusResponse = {
      found: true,
      employee: {
        id: employeeRow.id as string,
        full_name: employeeRow.full_name as string,
        position: employeeRow.position as string,
        geofence_exempt: policy.geofenceExemptEmployeeIds.includes(
          employeeRow.id as string
        ),
      } satisfies EmployeePublic,
      settings: publicSettings,
      phase,
      completionStatus,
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

    const res = apiOk(payload);
    return isNew ? attachDeviceCookie(res, cookieId) : res;
  } catch (err) {
    console.error('GET /api/attendance/status error:', err);
    return apiError('Terjadi kesalahan saat memeriksa status absensi.', 500);
  }
}
