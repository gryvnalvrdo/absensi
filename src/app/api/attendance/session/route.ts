import { metric } from '@vercel/functions';
import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  RATE_LIMIT_WINDOW_MS,
  SESSION_RATE_LIMIT_MAX,
  SESSION_TOKEN_TTL_SECONDS,
} from '@/lib/constants';
import {
  evaluateCheckInWindow,
  evaluateCheckOutWindow,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import { verifyPin } from '@/lib/security/pinHash';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';

const sessionSchema = z.object({
  employeeId: z.string().uuid('ID anggota tidak valid.'),
  actionType: z.enum(['check_in', 'check_out'], {
    error: 'Jenis absensi harus check_in atau check_out.',
  }),
  pin: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'PIN harus terdiri dari 4 digit angka.')
    .optional(),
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

  try {
    const adminClient = createAdminSupabaseClient();
    const [employeeResult, settings] = await Promise.all([
      adminClient
        .from('employees')
        .select('id, full_name, is_active, pin_hash')
        .eq('id', parsed.data.employeeId)
        .maybeSingle(),
      fetchAppSettings(),
    ]);

    if (employeeResult.error || !employeeResult.data) {
      return apiError('Anggota tidak ditemukan.', 404);
    }

    if (!employeeResult.data.is_active) {
      return apiError('Anggota sedang dinonaktifkan oleh Admin.', 403);
    }

    if (settings.require_pin) {
      const pinHash = employeeResult.data.pin_hash as string | null;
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

    const now = new Date();
    const { dateStr } = getLocalDateTimeParts(now, settings.timezone);

    const { data: todayLog, error: logError } = await adminClient
      .from('attendance_logs')
      .select('id, status, check_in_at, check_out_at')
      .eq('employee_id', parsed.data.employeeId)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (logError) {
      return apiError('Gagal memverifikasi status absensi harian.', 500);
    }

    if (parsed.data.actionType === 'check_in') {
      if (todayLog) {
        return apiError('Anda sudah melakukan absen masuk hari ini.', 409);
      }
      const checkInEval = evaluateCheckInWindow(now, settings);
      if (!checkInEval.allowed) {
        return apiError(
          checkInEval.reason ?? 'Absen masuk belum atau sudah tidak dibuka.',
          403
        );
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
      const checkOutEval = evaluateCheckOutWindow(
        now,
        todayLog.check_in_at as string,
        settings
      );
      if (!checkOutEval.allowed) {
        return apiError(
          checkOutEval.reason ?? 'Absen pulang belum atau sudah tidak dibuka.',
          403
        );
      }
    }

    const expiresAt = new Date(
      now.getTime() + SESSION_TOKEN_TTL_SECONDS * 1000
    ).toISOString();

    const { data: sessionRow, error: insertError } = await adminClient
      .from('attendance_sessions')
      .insert({
        employee_id: parsed.data.employeeId,
        action_type: parsed.data.actionType,
        expires_at: expiresAt,
      })
      .select('token, expires_at, action_type')
      .single();

    if (insertError || !sessionRow) {
      return apiError('Gagal membuat token sesi kamera live.', 500);
    }

    // Pembersihan ringan token kedaluwarsa (> 24 jam)
    const cleanupCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    await adminClient
      .from('attendance_sessions')
      .delete()
      .lt('expires_at', cleanupCutoff);

    metric('attendance.session_created', 1, {
      action: parsed.data.actionType,
    });

    return apiOk({
      sessionToken: sessionRow.token as string,
      expiresAt: sessionRow.expires_at as string,
      actionType: sessionRow.action_type as 'check_in' | 'check_out',
    });
  } catch (err) {
    console.error('POST /api/attendance/session error:', err);
    return apiError('Terjadi kesalahan saat memulai sesi absensi.', 500);
  }
}
