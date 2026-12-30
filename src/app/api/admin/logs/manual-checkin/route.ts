import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import {
  CHECK_OUT_ONLY_MARKER,
  hasActualCheckIn,
} from '@/lib/attendance/dailyState';
import { parseClockToSeconds } from '@/lib/attendance/policyConfig';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { buildIsoTimestampInTimezone } from '@/lib/attendance/scheduleWindow';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { AttendanceLog } from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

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
  adminNote: z.string().trim().min(3, 'Alasan minimal 3 karakter.').max(300),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  const auth = await requireAdmin({ strict: true });
  if (!auth.authorized) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400, NO_STORE);
  }

  const parsed = manualCheckInSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data absen manual tidak valid.',
      400,
      NO_STORE
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const settings = await fetchAppSettings();
    const defaultTimezone =
      normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const today = getLocalDateTimeParts(new Date(), defaultTimezone).dateStr;
    const attendanceDate = parsed.data.attendanceDate ?? today;

    const { data: employee, error: empErr } = await adminClient
      .from('employees')
      .select('id, full_name, is_active')
      .eq('id', parsed.data.employeeId)
      .maybeSingle();

    if (empErr || !employee) {
      return apiError('Anggota tidak ditemukan.', 404, NO_STORE);
    }

    if (!employee.is_active) {
      return apiError('Anggota sedang dinonaktifkan.', 403, NO_STORE);
    }

    const { data: existingData, error: logErr } = await adminClient
      .from('attendance_logs')
      .select('*')
      .eq('employee_id', employee.id)
      .eq('attendance_date', attendanceDate)
      .maybeSingle();

    if (logErr) {
      return apiError('Gagal memeriksa status absensi anggota.', 500, NO_STORE);
    }

    const existingLog = (existingData as AttendanceLog | null) ?? null;
    if (hasActualCheckIn(existingLog)) {
      return apiError('Anggota sudah tercatat absen masuk pada tanggal ini.', 409, NO_STORE);
    }

    const checkInIso = buildIsoTimestampInTimezone(
      attendanceDate,
      parsed.data.checkInTime,
      defaultTimezone
    );
    // Manual entries are excused from lateness; today's policy cannot date a backfilled entry.
    const cutoff = attendanceDate === today
      ? (await loadAttendancePolicy({ strictRead: true })).lateAfterTime : null;
    const manualTiming = {
      check_in_late_after: cutoff,
      check_in_late_minutes: cutoff === null ? null : 0,
    };

    const { error: correctionErr } = await adminClient.rpc('correct_attendance', {
      p_action: 'manual_checkin',
      p_actor: auth.session.user.id,
      p_reason: parsed.data.adminNote,
      p_log_id: existingLog?.id ?? null,
      p_version: existingLog?.updated_at ?? null,
      p_values: {
        employee_id: employee.id,
        attendance_date: attendanceDate,
        check_in_at: checkInIso,
        ...manualTiming,
        anomaly_note: existingLog?.anomaly_note?.split(' | ')
          .filter((part) => part && !part.includes(CHECK_OUT_ONLY_MARKER)).join(' | ') || null,
      },
    });
    if (correctionErr) {
      if (['40001', '23505'].includes(correctionErr.code)) {
        return apiError('Catatan berubah. Muat ulang sebelum mengoreksi.', 409, NO_STORE);
      }
      return apiError('Gagal menyimpan absen masuk manual dan riwayat koreksi.', 500, NO_STORE);
    }

    after(() =>
      broadcastAttendanceChange({ date: attendanceDate, source: 'check_in' })
    );

    return apiOk(
      {
        employeeId: employee.id,
        attendanceDate,
        checkInTime: parsed.data.checkInTime,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    console.error('POST /api/admin/logs/manual-checkin error:', err);
    return apiError('Terjadi kesalahan saat mencatat absen manual.', 500, NO_STORE);
  }
}
