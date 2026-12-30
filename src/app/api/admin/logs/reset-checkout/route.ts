import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import type { AttendanceLog } from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const resetSchema = z.object({
  logId: z.string().uuid('ID log absensi tidak valid.'),
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter.').max(300),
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

  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'ID absensi tidak valid.',
      400,
      NO_STORE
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
      return apiError('Gagal membaca data log absensi.', 500, NO_STORE);
    }
    if (!logRow) {
      return apiError('Data absensi tidak ditemukan.', 404, NO_STORE);
    }

    const log = logRow as AttendanceLog;
    if (
      parsed.data.expectedUpdatedAt &&
      log.updated_at !== parsed.data.expectedUpdatedAt
    ) {
      return apiError(
        'Catatan berubah. Muat ulang sebelum mereset.',
        409,
        NO_STORE
      );
    }
    if (!log.check_out_at) {
      return apiError('Anggota ini belum memiliki catatan absen pulang.', 400, NO_STORE);
    }

    const { error: resetErr } = await adminClient.rpc('correct_attendance', {
      p_action: 'reset_checkout', p_actor: auth.session.user.id,
      p_reason: parsed.data.reason, p_log_id: log.id,
      p_version: parsed.data.expectedUpdatedAt ?? log.updated_at, p_values: {},
    });
    if (resetErr) {
      if (resetErr.code === '40001') return apiError('Catatan berubah. Muat ulang sebelum mereset.', 409, NO_STORE);
      return apiError('Gagal mereset absen pulang dan menyimpan riwayat koreksi.', 500, NO_STORE);
    }

    after(() =>
      broadcastAttendanceChange({
        date: log.attendance_date,
        source: 'check_out',
      })
    );

    return apiOk({ resetLogId: log.id }, 200, NO_STORE);
  } catch (err) {
    console.error('POST /api/admin/logs/reset-checkout error:', err);
    return apiError('Terjadi kesalahan saat mereset absen pulang.', 500, NO_STORE);
  }
}
