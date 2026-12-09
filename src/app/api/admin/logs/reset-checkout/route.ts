import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { isCheckOutOnlyLog } from '@/lib/attendance/dailyState';
import { invalidateFirstAttendanceCache } from '@/lib/attendance/monthlyRecapServer';
import { STORAGE_BUCKET_NAME } from '@/lib/constants';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import type { AttendanceLog } from '@/types/attendance';

const resetSchema = z.object({
  logId: z.string().uuid('ID log absensi tidak valid.'),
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

  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'ID absensi tidak valid.',
      400
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const { data: logRow, error: fetchErr } = await adminClient
      .from('attendance_logs')
      .select('*')
      .eq('id', parsed.data.logId)
      .maybeSingle();

    if (fetchErr) {
      return apiError('Gagal membaca data log absensi.', 500);
    }
    if (!logRow) {
      return apiError('Data absensi tidak ditemukan.', 404);
    }

    const log = logRow as AttendanceLog;
    if (!log.check_out_at) {
      return apiError('Anggota ini belum memiliki catatan absen pulang.', 400);
    }

    if (log.check_out_photo_path) {
      await adminClient.storage
        .from(STORAGE_BUCKET_NAME)
        .remove([log.check_out_photo_path]);
    }

    if (isCheckOutOnlyLog(log)) {
      const { error: delErr } = await adminClient
        .from('attendance_logs')
        .delete()
        .eq('id', log.id);
      if (delErr) {
        return apiError('Gagal mereset catatan absen pulang.', 500);
      }
    } else {
      const { error: updErr } = await adminClient
        .from('attendance_logs')
        .update({
          check_out_at: null,
          check_out_photo_path: null,
          check_out_status: null,
          check_out_latitude: null,
          check_out_longitude: null,
          check_out_gps_accuracy: null,
          check_out_distance_meters: null,
          check_out_device_hash: null,
          check_out_camera_label: null,
          check_out_user_agent: null,
        })
        .eq('id', log.id);

      if (updErr) {
        return apiError('Gagal mereset catatan absen pulang.', 500);
      }
    }

    invalidateFirstAttendanceCache();
    after(() =>
      broadcastAttendanceChange({
        date: log.attendance_date,
        source: 'check_out',
      })
    );

    return apiOk({ resetLogId: log.id });
  } catch (err) {
    console.error('POST /api/admin/logs/reset-checkout error:', err);
    return apiError('Terjadi kesalahan saat mereset absen pulang.', 500);
  }
}
