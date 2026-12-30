import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { computeAttendanceTimeOverride } from '@/lib/attendance/overrideTime';
import { parseClockToSeconds } from '@/lib/attendance/policyConfig';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { AttendanceLog } from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const overrideTimeSchema = z.object({
  logId: z.string().uuid('ID log absensi tidak valid.'),
  checkInTime: z
    .string()
    .trim()
    .refine((v) => parseClockToSeconds(v) !== null, {
      message: 'Format jam masuk harus HH:MM (contoh 08:55).',
    }),
  checkOutTime: z
    .string()
    .trim()
    .refine((v) => parseClockToSeconds(v) !== null, {
      message: 'Format jam pulang harus HH:MM (contoh 17:00).',
    })
    .optional(),
  adminNote: z
    .string()
    .trim()
    .max(200, 'Catatan maksimal 200 karakter.')
    .optional()
    .default(''),
  expectedUpdatedAt: z.string().trim().max(64).optional(),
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

  const parsed = overrideTimeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data perubahan jam tidak valid.',
      400,
      NO_STORE
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const [settings, policy, logRes] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
      adminClient
        .from('attendance_logs')
        .select('*')
        .eq('id', parsed.data.logId)
        .maybeSingle(),
    ]);

    if (logRes.error) {
      return apiError('Gagal membaca data log absensi.', 500, NO_STORE);
    }
    if (!logRes.data) {
      return apiError('Data absensi tidak ditemukan.', 404, NO_STORE);
    }

    const existingLog = logRes.data as AttendanceLog;
    if (
      parsed.data.expectedUpdatedAt &&
      existingLog.updated_at !== parsed.data.expectedUpdatedAt
    ) {
      return apiError(
        'Catatan absensi ini sudah berubah di tab lain. Muat ulang halaman sebelum mengubah jam.',
        409,
        NO_STORE
      );
    }
    const defaultTimezone =
      normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const trimmedNote = parsed.data.adminNote.trim();

    const override = computeAttendanceTimeOverride({
      existingLog,
      checkInTime: parsed.data.checkInTime,
      checkOutTime: parsed.data.checkOutTime ?? null,
      lateAfterTime: existingLog.check_in_late_after,
      checkOutStartTime: policy.checkOutStartTime,
      defaultTimezone,
      adminName: auth.session.adminName,
      customNote: trimmedNote || undefined,
    });

    if (!override.ok) {
      return apiError(override.error, 400, NO_STORE);
    }

    const auditReason =
      trimmedNote.length >= 3 ? trimmedNote : override.adminNote;

    const { error: updateErr } = await adminClient.rpc('correct_attendance', {
      p_action: 'override_time',
      p_actor: auth.session.user.id,
      p_reason: auditReason,
      p_log_id: existingLog.id,
      p_version: parsed.data.expectedUpdatedAt ?? existingLog.updated_at,
      p_values: {
        check_in_at: override.checkInAt,
        check_out_at: override.checkOutAt,
        check_out_status: override.checkOutStatus,
        status: override.status,
        admin_note: override.adminNote,
        check_in_late_minutes: override.lateMinutes,
      },
    });

    if (updateErr) {
      if (updateErr.code === '40001') {
        return apiError('Catatan berubah. Muat ulang sebelum mengoreksi.', 409, NO_STORE);
      }
      console.error('Update override-time error:', updateErr);
      return apiError('Gagal memperbarui jam absensi.', 500, NO_STORE);
    }

    after(() =>
      broadcastAttendanceChange({
        date: existingLog.attendance_date,
        source: 'check_in',
      })
    );

    return apiOk(
      {
        logId: existingLog.id,
        checkInAt: override.checkInAt,
        checkOutAt: override.checkOutAt,
        status: override.status,
        isLate: override.isLate,
        lateMinutes: override.lateMinutes,
        adminNote: override.adminNote,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    console.error('POST /api/admin/logs/override-time error:', err);
    return apiError(
      'Terjadi kesalahan saat memperbarui jam absensi.',
      500,
      NO_STORE
    );
  }
}
