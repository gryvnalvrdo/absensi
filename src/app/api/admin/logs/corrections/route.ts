import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const querySchema = z.object({
  logId: z.string().uuid('ID log absensi tidak valid.').optional(),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD.')
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

interface CorrectionRow {
  id: number;
  recorded_at: string;
  actor_id: string;
  employee_id: string;
  attendance_date: string;
  log_id: string;
  action: 'manual_checkin' | 'override_time' | 'reset_checkout';
  reason: string;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
}

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    logId: searchParams.get('logId')?.trim() || undefined,
    date: searchParams.get('date')?.trim() || undefined,
    limit: searchParams.get('limit')?.trim() || undefined,
  });

  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Parameter riwayat koreksi tidak valid.',
      400,
      NO_STORE
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    let query = adminClient
      .from('attendance_corrections')
      .select(
        'id, recorded_at, actor_id, employee_id, attendance_date, log_id, action, reason, before_state, after_state'
      )
      .order('recorded_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(parsed.data.limit);

    if (parsed.data.logId) {
      query = query.eq('log_id', parsed.data.logId);
    }
    if (parsed.data.date) {
      query = query.eq('attendance_date', parsed.data.date);
    }

    const { data: rawRows, error } = await query;
    if (error) {
      console.error('GET /api/admin/logs/corrections error:', error);
      return apiError('Gagal memuat riwayat koreksi absensi.', 500, NO_STORE);
    }

    const rows = (rawRows ?? []) as CorrectionRow[];
    const actorIds = Array.from(new Set(rows.map((r) => r.actor_id)));
    const employeeIds = Array.from(new Set(rows.map((r) => r.employee_id)));

    const actorNames = new Map<string, string>();
    const employeeNames = new Map<string, string>();

    const [actorsRes, employeesRes] = await Promise.all([
      actorIds.length > 0
        ? adminClient
            .from('admin_users')
            .select('user_id, full_name')
            .in('user_id', actorIds)
        : Promise.resolve({ data: [], error: null }),
      employeeIds.length > 0
        ? adminClient
            .from('employees')
            .select('id, full_name')
            .in('id', employeeIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (actorsRes.error) {
      console.error(
        'GET /api/admin/logs/corrections admin_users lookup failed:',
        actorsRes.error
      );
    } else if (actorsRes.data) {
      for (const actor of actorsRes.data as Array<{
        user_id: string;
        full_name: string | null;
      }>) {
        actorNames.set(actor.user_id, actor.full_name?.trim() || 'Admin');
      }
    }

    if (!employeesRes.error && employeesRes.data) {
      for (const emp of employeesRes.data as Array<{
        id: string;
        full_name: string;
      }>) {
        employeeNames.set(emp.id, emp.full_name);
      }
    }

    const items = rows.map((row) => ({
      id: row.id,
      recordedAt: row.recorded_at,
      actorId: row.actor_id,
      actorName: actorNames.get(row.actor_id) ?? 'Admin',
      employeeId: row.employee_id,
      employeeName: employeeNames.get(row.employee_id) ?? 'Anggota Terhapus',
      attendanceDate: row.attendance_date,
      logId: row.log_id,
      action: row.action,
      reason: row.reason,
      beforeState: row.before_state,
      afterState: row.after_state,
    }));

    return apiOk({ items }, 200, NO_STORE);
  } catch (err) {
    console.error('GET /api/admin/logs/corrections fatal error:', err);
    return apiError('Terjadi kesalahan saat memuat riwayat koreksi.', 500, NO_STORE);
  }
}
