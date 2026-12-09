import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import {
  CHECK_OUT_ONLY_MARKER,
  hasActualCheckIn,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import { invalidateFirstAttendanceCache } from '@/lib/attendance/monthlyRecapServer';
import { parseClockToSeconds } from '@/lib/attendance/policyConfig';
import { buildIsoTimestampInTimezone } from '@/lib/attendance/scheduleWindow';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { AttendanceLog } from '@/types/attendance';

const manualCheckInSchema = z.object({
  employeeId: z.string().uuid('ID anggota tidak valid.'),
  attendanceDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD.')
    .optional(),
  checkInTime: z
    .string()
    .trim()
    .refine((v) => parseClockToSeconds(v) !== null, {
      message: 'Format jam harus HH:MM (contoh 09:00).',
    })
    .default('09:00'),
  adminNote: z.string().trim().max(300).optional(),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403
    );
  }

  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400);
  }

  const parsed = manualCheckInSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data absen manual tidak valid.',
      400
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const settings = await fetchAppSettings();
    const defaultTimezone =
      normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const attendanceDate =
      parsed.data.attendanceDate ??
      getLocalDateTimeParts(new Date(), defaultTimezone).dateStr;

    const { data: employee, error: empErr } = await adminClient
      .from('employees')
      .select('id, full_name, is_active')
      .eq('id', parsed.data.employeeId)
      .maybeSingle();

    if (empErr || !employee) {
      return apiError('Anggota tidak ditemukan.', 404);
    }

    if (!employee.is_active) {
      return apiError('Anggota sedang dinonaktifkan.', 403);
    }

    const { data: existingData, error: logErr } = await adminClient
      .from('attendance_logs')
      .select('*')
      .eq('employee_id', employee.id)
      .eq('attendance_date', attendanceDate)
      .maybeSingle();

    if (logErr) {
      return apiError('Gagal memeriksa status absensi anggota.', 500);
    }

    const existingLog = (existingData as AttendanceLog | null) ?? null;
    if (hasActualCheckIn(existingLog)) {
      return apiError('Anggota sudah tercatat absen masuk pada tanggal ini.', 409);
    }

    const checkInIso = buildIsoTimestampInTimezone(
      attendanceDate,
      parsed.data.checkInTime,
      defaultTimezone
    );
    const noteText =
      parsed.data.adminNote?.trim() ||
      'Diabsenkan oleh Admin (sudah melapor)';

    if (existingLog && isCheckOutOnlyLog(existingLog)) {
      const cleanedAnomaly =
        existingLog.anomaly_note
          ?.split(' | ')
          .filter((p) => p && !p.includes(CHECK_OUT_ONLY_MARKER))
          .join(' | ') ?? null;

      const { error: updateErr } = await adminClient
        .from('attendance_logs')
        .update({
          check_in_at: checkInIso,
          check_in_photo_path: null,
          status: 'manual_admin',
          admin_note: noteText,
          anomaly_note: cleanedAnomaly,
        })
        .eq('id', existingLog.id);

      if (updateErr) {
        return apiError('Gagal menyimpan absen masuk manual.', 500);
      }
    } else {
      const { error: insertErr } = await adminClient
        .from('attendance_logs')
        .insert({
          employee_id: employee.id,
          attendance_date: attendanceDate,
          check_in_at: checkInIso,
          check_in_photo_path: null,
          status: 'manual_admin',
          admin_note: noteText,
        });

      if (insertErr) {
        if (insertErr.code === '23505') {
          return apiError('Anggota sudah memiliki catatan absensi hari ini.', 409);
        }
        return apiError('Gagal menyimpan absen masuk manual.', 500);
      }
    }

    invalidateFirstAttendanceCache();
    after(() =>
      broadcastAttendanceChange({ date: attendanceDate, source: 'check_in' })
    );

    return apiOk({
      employeeId: employee.id,
      attendanceDate,
      checkInTime: parsed.data.checkInTime,
    });
  } catch (err) {
    console.error('POST /api/admin/logs/manual-checkin error:', err);
    return apiError('Terjadi kesalahan saat mencatat absen manual.', 500);
  }
}
