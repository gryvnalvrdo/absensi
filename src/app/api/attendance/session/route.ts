import { metric } from '@vercel/functions';
import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  hasActualCheckIn,
  hasActualCheckOut,
} from '@/lib/attendance/dailyState';
import {
  loadAttendancePolicy,
  toPublicGeofencePolicy,
} from '@/lib/attendance/policyStore';
import { evaluateAttendanceScheduleWindow } from '@/lib/attendance/scheduleWindow';
import {
  MAX_ACTIVE_SESSIONS_PER_EMPLOYEE,
  RATE_LIMIT_WINDOW_MS,
  SESSION_RATE_LIMIT_MAX,
  SESSION_TOKEN_TTL_SECONDS,
} from '@/lib/constants';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { resolveIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { isValidCoordinate } from '@/lib/geo/formatCoords';
import { evaluateGeofence } from '@/lib/geo/geofence';
import {
  attachDeviceCookie,
  normalizeClientDeviceHash,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import {
  hashCookieForProof,
  signSessionProof,
} from '@/lib/security/signedProofs';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  findEmployeeByNormalizedName,
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
  validateCompleteFullNameInput,
  validateEmployeePositionInput,
} from '@/lib/supabase/employeeLookup';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { AttendanceLog, EmployeePublic } from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const sessionSchema = z.object({
  employeeId: z.string().uuid('ID anggota tidak valid.'),
  fullName: z.string().trim().max(120).optional(),
  position: z.string().trim().max(120).optional(),
  actionType: z.enum(['check_in', 'check_out'], {
    error: 'Jenis absensi harus check_in atau check_out.',
  }),
  deviceHash: z
    .string({ error: 'Identitas perangkat belum siap.' })
    .trim()
    .min(12, 'Identitas perangkat belum siap. Muat ulang halaman lalu coba lagi.')
    .max(128),
  clientTimezone: z.string().trim().max(64).optional(),
  latitude: z.coerce
    .number({ error: 'Lokasi GPS wajib terdeteksi sebelum membuka sesi.' })
    .min(-90)
    .max(90),
  longitude: z.coerce
    .number({ error: 'Lokasi GPS wajib terdeteksi sebelum membuka sesi.' })
    .min(-180)
    .max(180),
  gpsAccuracy: z.coerce.number().min(0).max(50_000).optional(),
});

export async function POST(request: Request) {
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
  const rate = checkRateLimit(
    `session:${ip}`,
    SESSION_RATE_LIMIT_MAX,
    RATE_LIMIT_WINDOW_MS
  );
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan sesi kamera. Silakan tunggu sebentar.',
      429,
      { 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400);
  }

  const parsed = sessionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data permintaan sesi tidak valid.',
      400
    );
  }

  if (!isValidCoordinate(parsed.data.latitude, parsed.data.longitude)) {
    return apiError('Koordinat GPS tidak valid atau belum terdeteksi.', 400);
  }

  const normalizedDeviceHash = normalizeClientDeviceHash(parsed.data.deviceHash);
  if (!normalizedDeviceHash) {
    return apiError(
      'Identitas perangkat tidak valid. Muat ulang halaman lalu coba lagi.',
      400
    );
  }

  const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);

  try {
    const adminClient = createAdminSupabaseClient();
    const [existingResult, settings, policy] = await Promise.all([
      adminClient
        .from('employees')
        .select('id, full_name, position, is_active')
        .eq('id', parsed.data.employeeId)
        .maybeSingle(),
      fetchAppSettings(),
      loadAttendancePolicy(),
    ]);

    if (existingResult.error) {
      return apiError('Gagal memeriksa data anggota.', 500, NO_STORE);
    }

    const effectiveTimezone = resolveIndonesianTimezone({
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      clientTimezone: parsed.data.clientTimezone,
      fallbackTimezone: settings.timezone,
    });

    const now = new Date();
    const { dateStr } = getLocalDateTimeParts(now, effectiveTimezone);

    // 1. Penegakan jam absensi dinamis sebelum membuat entitas/sesi baru
    const scheduleEval = evaluateAttendanceScheduleWindow(
      now,
      parsed.data.actionType,
      effectiveTimezone,
      { policy }
    );
    if (!scheduleEval.allowed) {
      return apiError(
        scheduleEval.reason ?? 'Di luar jam absensi yang ditentukan.',
        403
      );
    }

    const employeeRecord = existingResult.data as {
      id: string;
      full_name: string;
      position: string;
      is_active: boolean;
    } | null;

    if (!employeeRecord) {
      return apiError(
        'Nama Anda tidak terdaftar dalam daftar absensi. Hubungi Admin HRD.',
        403,
        NO_STORE
      );
    } else if (!employeeRecord.is_active) {
      return apiError('Anggota sedang dinonaktifkan oleh Admin.', 403, NO_STORE);
    }

    // 2. Validasi geofencing lokasi kantor di server (kecuali anggota Bebas Lokasi)
    const isExemptEmployee = policy.geofenceExemptEmployeeIds.includes(
      employeeRecord.id
    );
    const geoEval = evaluateGeofence({
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      gpsAccuracy: parsed.data.gpsAccuracy,
      policy: toPublicGeofencePolicy(policy),
      isExempt: isExemptEmployee,
    });
    if (!geoEval.allowed) {
      return apiError(
        geoEval.reason ?? 'Anda berada di luar jangkauan lokasi kantor.',
        403
      );
    }

    const { data: todayLogRaw, error: logError } = await adminClient
      .from('attendance_logs')
      .select(
        'id, status, check_in_at, check_in_photo_path, check_in_latitude, check_in_device_hash, check_out_at, check_out_device_hash, anomaly_note'
      )
      .eq('employee_id', employeeRecord.id)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (logError) {
      return apiError('Gagal memverifikasi status absensi harian.', 500);
    }

    const todayLog = (todayLogRaw as AttendanceLog | null) ?? null;

    if (parsed.data.actionType === 'check_in' && hasActualCheckIn(todayLog)) {
      return apiError('Anda sudah melakukan absen masuk hari ini.', 409);
    }

    if (parsed.data.actionType === 'check_out' && hasActualCheckOut(todayLog)) {
      return apiError('Anda sudah melakukan absen pulang hari ini.', 409);
    }

    const needsPosition = isEmployeePositionUnset(
      employeeRecord.position as string
    );
    const needsFullName = needsEmployeeFullNameInput(
      employeeRecord.full_name as string,
      employeeRecord.position as string
    );
    let effectiveFullName = employeeRecord.full_name as string;
    let effectivePosition = employeeRecord.position as string;

    if (needsPosition) {
      const posCheck = validateEmployeePositionInput(
        parsed.data.position ?? ''
      );
      if (!posCheck.valid) {
        return apiError(posCheck.error, 400);
      }
      effectivePosition = posCheck.value;
    }

    if (needsFullName) {
      const nameCheck = validateCompleteFullNameInput(
        parsed.data.fullName ?? ''
      );
      if (!nameCheck.valid) {
        return apiError(nameCheck.error, 400);
      }
      const dup = await findEmployeeByNormalizedName(
        adminClient,
        nameCheck.value
      );
      if (dup.error) {
        return apiError('Gagal memeriksa data anggota.', 500);
      }
      if (dup.data && dup.data.id !== employeeRecord.id) {
        return apiError(
          `Nama "${dup.data.full_name}" sudah terdaftar untuk anggota lain. Periksa kembali nama Anda.`,
          409
        );
      }
      effectiveFullName = nameCheck.value;
    }

    const nowIso = now.toISOString();
    const { data: activeSessions, error: activeSessionErr } = await adminClient
      .from('attendance_sessions')
      .select('token')
      .eq('employee_id', employeeRecord.id)
      .is('used_at', null)
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: false });

    if (activeSessionErr) {
      return apiError('Gagal memverifikasi antrean sesi kamera.', 500);
    }

    // Sesi aktif tetap dibatasi per anggota, tetapi permintaan terbaru selalu
    // menang: sesi tertua dihanguskan, bukan permintaan baru yang ditolak.
    // Menolak permintaan baru membuat siapa pun yang tahu nama seseorang
    // bisa mengunci orang tersebut dari absensi.
    const staleTokens = (activeSessions ?? [])
      .slice(MAX_ACTIVE_SESSIONS_PER_EMPLOYEE - 1)
      .map((row) => row.token as string);
    if (staleTokens.length > 0) {
      const { error: expireErr } = await adminClient
        .from('attendance_sessions')
        .update({ expires_at: nowIso })
        .in('token', staleTokens)
        .is('used_at', null);

      if (expireErr) {
        return apiError('Gagal memverifikasi antrean sesi kamera.', 500);
      }
    }

    const expiresAt = new Date(
      now.getTime() + SESSION_TOKEN_TTL_SECONDS * 1000
    ).toISOString();

    const { data: sessionRow, error: insertError } = await adminClient
      .from('attendance_sessions')
      .insert({
        employee_id: employeeRecord.id,
        action_type: parsed.data.actionType,
        expires_at: expiresAt,
      })
      .select('token, expires_at, action_type')
      .single();

    if (insertError || !sessionRow) {
      return apiError('Gagal membuat token sesi kamera live.', 500);
    }

    const cleanupCutoff = new Date(
      now.getTime() - 24 * 60 * 60 * 1000
    ).toISOString();
    await adminClient
      .from('attendance_sessions')
      .delete()
      .lt('expires_at', cleanupCutoff);

    metric('attendance.session_created', 1, {
      action: parsed.data.actionType,
    });

    const employeePublic: EmployeePublic = {
      id: employeeRecord.id,
      full_name: effectiveFullName,
      position: effectivePosition,
      geofence_exempt: isExemptEmployee,
      needs_position: false,
      needs_full_name: false,
      bound_device: false,
      bound_to_other_device: false,
    };

    const sessionProof = signSessionProof({
      token: sessionRow.token as string,
      employeeId: employeeRecord.id,
      actionType: sessionRow.action_type as 'check_in' | 'check_out',
      deviceHash: normalizedDeviceHash,
      cookieHash: hashCookieForProof(cookieId),
      lat: parsed.data.latitude,
      lng: parsed.data.longitude,
      exp: new Date(sessionRow.expires_at as string).getTime(),
    });

    const response = apiOk(
      {
        sessionToken: sessionRow.token as string,
        sessionProof,
        expiresAt: sessionRow.expires_at as string,
        actionType: sessionRow.action_type as 'check_in' | 'check_out',
        employee: employeePublic,
      },
      200,
      NO_STORE
    );
    return isNew ? attachDeviceCookie(response, cookieId) : response;
  } catch (err) {
    console.error('POST /api/attendance/session error:', err);
    return apiError(
      'Terjadi kesalahan saat memulai sesi absensi.',
      500,
      NO_STORE
    );
  }
}
