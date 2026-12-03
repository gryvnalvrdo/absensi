import { metric } from '@vercel/functions';
import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  hasActualCheckIn,
  hasActualCheckOut,
} from '@/lib/attendance/dailyState';
import {
  RATE_LIMIT_WINDOW_MS,
  SESSION_RATE_LIMIT_MAX,
  SESSION_TOKEN_TTL_SECONDS,
} from '@/lib/constants';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { resolveIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { verifyPin } from '@/lib/security/pinHash';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  findEmployeeByNormalizedName,
  normalizePersonText,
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
  pin: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'PIN harus terdiri dari 4 digit angka.')
    .optional(),
  clientTimezone: z.string().trim().max(64).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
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

  const normalizedName = normalizePersonText(parsed.data.fullName);
  const normalizedPosition = normalizePersonText(parsed.data.position);

  try {
    const adminClient = createAdminSupabaseClient();
    const [existingResult, settings] = await Promise.all([
      findEmployeeByNormalizedName(adminClient, normalizedName),
      fetchAppSettings(),
    ]);

    if (existingResult.error) {
      return apiError('Gagal memeriksa data anggota.', 500);
    }

    let employeeRecord = existingResult.data;

    if (!employeeRecord) {
      if (settings.require_pin) {
        return apiError(
          'Mode PIN wajib sedang aktif. Anggota baru perlu didaftarkan dan diberi PIN oleh Admin terlebih dahulu.',
          403
        );
      }

      const { data: createdEmp, error: createEmpErr } = await adminClient
        .from('employees')
        .insert({
          full_name: normalizedName,
          position: normalizedPosition,
          is_active: true,
        })
        .select('id, full_name, position, is_active, pin_hash')
        .single();

      if (createEmpErr || !createdEmp) {
        return apiError('Gagal mendaftarkan identitas anggota.', 500);
      }
      employeeRecord = {
        id: createdEmp.id as string,
        full_name: createdEmp.full_name as string,
        position: createdEmp.position as string,
        is_active: createdEmp.is_active as boolean,
        pin_hash: (createdEmp.pin_hash as string | null) ?? null,
      };
    } else {
      if (!employeeRecord.is_active) {
        return apiError('Anggota sedang dinonaktifkan oleh Admin.', 403);
      }

      if (
        employeeRecord.position.toLowerCase() !==
        normalizedPosition.toLowerCase()
      ) {
        await adminClient
          .from('employees')
          .update({ position: normalizedPosition })
          .eq('id', employeeRecord.id);
        employeeRecord.position = normalizedPosition;
      }

      if (settings.require_pin) {
        if (!employeeRecord.pin_hash) {
          return apiError(
            'PIN wajib aktif, tetapi PIN Anda belum diatur. Hubungi Admin.',
            403
          );
        }
        if (
          !parsed.data.pin ||
          !verifyPin(parsed.data.pin, employeeRecord.pin_hash)
        ) {
          return apiError('PIN 4 digit yang Anda masukkan salah.', 403);
        }
      }
    }

    const effectiveTimezone = resolveIndonesianTimezone({
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      clientTimezone: parsed.data.clientTimezone,
      fallbackTimezone: settings.timezone,
    });

    const now = new Date();
    const { dateStr } = getLocalDateTimeParts(now, effectiveTimezone);

    const { data: todayLogRaw, error: logError } = await adminClient
      .from('attendance_logs')
      .select(
        'id, status, check_in_at, check_in_photo_path, check_in_latitude, check_out_at, anomaly_note'
      )
      .eq('employee_id', employeeRecord.id)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (logError) {
      return apiError('Gagal memverifikasi status absensi harian.', 500);
    }

    const todayLog = (todayLogRaw as AttendanceLog | null) ?? null;

    if (todayLog && (todayLog.status === 'excused' || todayLog.status === 'sick')) {
      return apiError(
        'Status Anda hari ini tercatat Izin/Sakit oleh Admin.',
        400
      );
    }

    if (parsed.data.actionType === 'check_in' && hasActualCheckIn(todayLog)) {
      return apiError('Anda sudah melakukan absen masuk hari ini.', 409);
    }

    if (parsed.data.actionType === 'check_out' && hasActualCheckOut(todayLog)) {
      return apiError('Anda sudah melakukan absen pulang hari ini.', 409);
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

    return apiOk({
      sessionToken: sessionRow.token as string,
      expiresAt: sessionRow.expires_at as string,
      actionType: sessionRow.action_type as 'check_in' | 'check_out',
      employee: employeePublic,
    });
  } catch (err) {
    console.error('POST /api/attendance/session error:', err);
    return apiError('Terjadi kesalahan saat memulai sesi absensi.', 500);
  }
}
