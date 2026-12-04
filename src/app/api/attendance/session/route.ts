import { metric } from '@vercel/functions';
import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  hasActualCheckIn,
  hasActualCheckOut,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { evaluateAttendanceScheduleWindow } from '@/lib/attendance/scheduleWindow';
import {
  AUTO_REGISTER_LIMIT_PER_24H,
  MAX_ACTIVE_SESSIONS_PER_EMPLOYEE,
  RATE_LIMIT_WINDOW_MS,
  SESSION_RATE_LIMIT_MAX,
  SESSION_TOKEN_TTL_SECONDS,
} from '@/lib/constants';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { resolveIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { isValidCoordinate } from '@/lib/geo/formatCoords';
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
import {
  findEmployeeByNormalizedName,
  isAllowedPersonName,
  normalizePersonText,
  PERSON_NAME_RULE_MESSAGE,
} from '@/lib/supabase/employeeLookup';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { AttendanceLog, EmployeePublic } from '@/types/attendance';

const sessionSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Nama lengkap minimal 2 karakter.')
    .max(120, 'Nama lengkap maksimal 120 karakter.')
    .regex(/[a-zA-Z]/, 'Nama lengkap harus mengandung huruf yang valid.'),
  position: z
    .string()
    .trim()
    .min(2, 'Jabatan minimal 2 karakter.')
    .max(120, 'Jabatan maksimal 120 karakter.'),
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
  const existingCookieId = isNew ? null : cookieId;

  const normalizedName = normalizePersonText(parsed.data.fullName);
  const normalizedPosition = normalizePersonText(parsed.data.position);

  if (normalizedName.length < 2 || !isAllowedPersonName(normalizedName)) {
    return apiError(PERSON_NAME_RULE_MESSAGE, 400);
  }
  if (normalizedPosition.length < 2) {
    return apiError('Jabatan minimal 2 karakter.', 400);
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const [existingResult, settings, policy] = await Promise.all([
      findEmployeeByNormalizedName(adminClient, normalizedName),
      fetchAppSettings(),
      loadAttendancePolicy(),
    ]);

    if (existingResult.error) {
      return apiError('Gagal memeriksa data anggota.', 500);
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

    // 2. Cek konflik perangkat (1 perangkat = 1 orang/hari) SEBELUM mendaftarkan anggota baru
    const deviceUsedByOther = policy.enforceSingleDevicePerDay
      ? await hasOtherEmployeeDeviceConflict(
          adminClient,
          dateStr,
          existingResult.data?.id ?? null,
          normalizedDeviceHash,
          existingCookieId
        )
      : false;
    if (deviceUsedByOther) {
      return apiError(
        'Perangkat ini sudah digunakan untuk absensi anggota lain hari ini. Satu perangkat hanya dapat digunakan oleh 1 anggota per hari untuk mencegah titip absen.',
        403
      );
    }

    let employeeRecord = existingResult.data;

    if (!employeeRecord) {
      // Batas total pendaftaran otomatis agar request anonim tidak bisa
      // menambah baris anggota tanpa batas.
      const registrationWindowStart = new Date(
        now.getTime() - 24 * 60 * 60 * 1000
      ).toISOString();
      const { count: recentRegistrations, error: registrationCountErr } =
        await adminClient
          .from('employees')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', registrationWindowStart);

      if (registrationCountErr) {
        return apiError('Gagal memeriksa data anggota.', 500);
      }

      if ((recentRegistrations ?? 0) >= AUTO_REGISTER_LIMIT_PER_24H) {
        return apiError(
          'Pendaftaran anggota baru sedang dibatasi. Silakan hubungi Admin.',
          429
        );
      }

      const { data: createdEmp, error: createEmpErr } = await adminClient
        .from('employees')
        .insert({
          full_name: normalizedName,
          position: normalizedPosition,
          is_active: true,
        })
        .select('id, full_name, position, is_active')
        .single();

      if (createEmpErr || !createdEmp) {
        return apiError('Gagal mendaftarkan identitas anggota.', 500);
      }
      employeeRecord = {
        id: createdEmp.id as string,
        full_name: createdEmp.full_name as string,
        position: createdEmp.position as string,
        is_active: createdEmp.is_active as boolean,
      };
    } else if (!employeeRecord.is_active) {
      return apiError('Anggota sedang dinonaktifkan oleh Admin.', 403);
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

    if (
      policy.enforceSingleDevicePerDay &&
      parsed.data.actionType === 'check_out' &&
      hasActualCheckIn(todayLog) &&
      todayLog?.check_in_device_hash &&
      !isSameDeviceToken(
        todayLog.check_in_device_hash,
        normalizedDeviceHash,
        existingCookieId
      )
    ) {
      return apiError(
        'Absen pulang ditolak. Anda harus absen pulang menggunakan perangkat dan browser yang sama dengan saat absen masuk hari ini.',
        403
      );
    }

    if (
      policy.enforceSingleDevicePerDay &&
      parsed.data.actionType === 'check_in' &&
      todayLog &&
      isCheckOutOnlyLog(todayLog) &&
      todayLog.check_out_device_hash &&
      !isSameDeviceToken(
        todayLog.check_out_device_hash,
        normalizedDeviceHash,
        existingCookieId
      )
    ) {
      return apiError(
        'Absen masuk ditolak. Anda harus menggunakan perangkat dan browser yang sama dengan saat absen pulang hari ini.',
        403
      );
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
      full_name: employeeRecord.full_name,
      position: employeeRecord.position,
    };

    const response = apiOk({
      sessionToken: sessionRow.token as string,
      expiresAt: sessionRow.expires_at as string,
      actionType: sessionRow.action_type as 'check_in' | 'check_out',
      employee: employeePublic,
    });
    return isNew ? attachDeviceCookie(response, cookieId) : response;
  } catch (err) {
    console.error('POST /api/attendance/session error:', err);
    return apiError('Terjadi kesalahan saat memulai sesi absensi.', 500);
  }
}
