import { metric } from '@vercel/functions';
import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  RATE_LIMIT_WINDOW_MS,
  SESSION_RATE_LIMIT_MAX,
  SESSION_TOKEN_TTL_SECONDS,
} from '@/lib/constants';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { verifyPin } from '@/lib/security/pinHash';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { EmployeePublic } from '@/types/attendance';

const sessionSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Nama lengkap minimal 2 karakter.')
    .max(120, 'Nama lengkap maksimal 120 karakter.'),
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
});

function normalizePersonText(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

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
      adminClient
        .from('employees')
        .select('id, full_name, position, is_active, pin_hash')
        .ilike('full_name', normalizedName)
        .limit(1)
        .maybeSingle(),
      fetchAppSettings(),
    ]);

    if (existingResult.error) {
      return apiError('Gagal memeriksa data anggota.', 500);
    }

    let employeeRecord = existingResult.data;

    if (!employeeRecord) {
      if (parsed.data.actionType === 'check_out') {
        return apiError(
          'Data absen masuk atas nama tersebut belum ditemukan hari ini. Silakan lakukan Absen Masuk terlebih dahulu.',
          400
        );
      }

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
      employeeRecord = createdEmp;
    } else {
      if (!employeeRecord.is_active) {
        return apiError('Anggota sedang dinonaktifkan oleh Admin.', 403);
      }

      if (
        typeof employeeRecord.position === 'string' &&
        employeeRecord.position.toLowerCase() !== normalizedPosition.toLowerCase()
      ) {
        await adminClient
          .from('employees')
          .update({ position: normalizedPosition })
          .eq('id', employeeRecord.id);
        employeeRecord.position = normalizedPosition;
      }

      if (settings.require_pin) {
        const pinHash = employeeRecord.pin_hash as string | null;
        if (!pinHash) {
          return apiError(
            'PIN wajib aktif, tetapi PIN Anda belum diatur. Hubungi Admin.',
            403
          );
        }
        if (!parsed.data.pin || !verifyPin(parsed.data.pin, pinHash)) {
          return apiError('PIN 4 digit yang Anda masukkan salah.', 403);
        }
      }
    }

    const employeeId = employeeRecord.id as string;
    const now = new Date();
    const { dateStr } = getLocalDateTimeParts(now, settings.timezone);

    const { data: todayLog, error: logError } = await adminClient
      .from('attendance_logs')
      .select('id, status, check_in_at, check_out_at')
      .eq('employee_id', employeeId)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (logError) {
      return apiError('Gagal memverifikasi status absensi harian.', 500);
    }

    if (parsed.data.actionType === 'check_in') {
      if (todayLog) {
        return apiError('Anda sudah melakukan absen masuk hari ini.', 409);
      }
    } else {
      if (!todayLog) {
        return apiError(
          'Anda belum melakukan absen masuk hari ini sehingga belum dapat absen pulang.',
          400
        );
      }
      if (todayLog.status === 'excused' || todayLog.status === 'sick') {
        return apiError(
          'Status Anda hari ini tercatat Izin/Sakit, tidak memerlukan absen pulang.',
          400
        );
      }
      if (todayLog.check_out_at) {
        return apiError('Anda sudah melakukan absen pulang hari ini.', 409);
      }
    }

    const expiresAt = new Date(
      now.getTime() + SESSION_TOKEN_TTL_SECONDS * 1000
    ).toISOString();

    const { data: sessionRow, error: insertError } = await adminClient
      .from('attendance_sessions')
      .insert({
        employee_id: employeeId,
        action_type: parsed.data.actionType,
        expires_at: expiresAt,
      })
      .select('token, expires_at, action_type')
      .single();

    if (insertError || !sessionRow) {
      return apiError('Gagal membuat token sesi kamera live.', 500);
    }

    const cleanupCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    await adminClient
      .from('attendance_sessions')
      .delete()
      .lt('expires_at', cleanupCutoff);

    metric('attendance.session_created', 1, {
      action: parsed.data.actionType,
    });

    const employeePublic: EmployeePublic = {
      id: employeeId,
      full_name: employeeRecord.full_name as string,
      position: employeeRecord.position as string,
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
