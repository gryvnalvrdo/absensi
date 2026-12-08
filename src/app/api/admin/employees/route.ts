import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import {
  loadAttendancePolicy,
  saveAttendancePolicy,
} from '@/lib/attendance/policyStore';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  findEmployeeByNormalizedName,
  isAllowedPersonName,
  normalizePersonText,
  PERSON_NAME_RULE_MESSAGE,
} from '@/lib/supabase/employeeLookup';
import { fetchAllRows } from '@/lib/supabase/pagination';
import type { EmployeeAdmin } from '@/types/attendance';

const createEmployeeSchema = z.object({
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
  geofenceExempt: z.boolean().optional(),
});

const updateEmployeeSchema = z.object({
  id: z.string().uuid('ID anggota tidak valid.'),
  fullName: z
    .string()
    .trim()
    .min(2, 'Nama lengkap minimal 2 karakter.')
    .max(120)
    .optional(),
  position: z
    .string()
    .trim()
    .min(2, 'Jabatan minimal 2 karakter.')
    .max(120)
    .optional(),
  isActive: z.boolean().optional(),
  geofenceExempt: z.boolean().optional(),
});

const deleteSchema = z.object({
  id: z.string().uuid('ID anggota tidak valid.'),
});

interface EmployeeRow {
  id: string;
  full_name: string;
  position: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

function toEmployeeAdmin(
  row: EmployeeRow,
  exemptSet?: Set<string>
): EmployeeAdmin {
  return {
    id: row.id,
    full_name: row.full_name,
    position: row.position,
    is_active: row.is_active,
    geofence_exempt: exemptSet ? exemptSet.has(row.id) : false,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const [{ data, error }, policy] = await Promise.all([
      fetchAllRows<EmployeeRow>((from, to) =>
        adminClient
          .from('employees')
          .select('id, full_name, position, is_active, created_at, updated_at')
          .order('is_active', { ascending: false })
          .order('full_name', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      ),
      loadAttendancePolicy(),
    ]);

    if (error) {
      return apiError('Gagal memuat data anggota.', 500);
    }

    const exemptSet = new Set(policy.geofenceExemptEmployeeIds);
    return apiOk(
      data.map((row) => toEmployeeAdmin(row, exemptSet)),
      200,
      {
        'Cache-Control': 'private, no-store',
      }
    );
  } catch (err) {
    console.error('GET /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat memuat daftar anggota.', 500);
  }
}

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

  const parsed = createEmployeeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data anggota baru tidak valid.',
      400
    );
  }

  const cleanName = normalizePersonText(parsed.data.fullName);
  const cleanPosition = normalizePersonText(parsed.data.position);

  if (cleanName.length < 2 || !isAllowedPersonName(cleanName)) {
    return apiError(PERSON_NAME_RULE_MESSAGE, 400);
  }
  if (cleanPosition.length < 2) {
    return apiError('Jabatan minimal 2 karakter.', 400);
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const existing = await findEmployeeByNormalizedName(adminClient, cleanName);
    if (existing.data) {
      return apiError(
        `Anggota dengan nama "${existing.data.full_name}" sudah terdaftar.`,
        409
      );
    }

    const { data, error } = await adminClient
      .from('employees')
      .insert({
        full_name: cleanName,
        position: cleanPosition,
      })
      .select('id, full_name, position, is_active, created_at, updated_at')
      .single();

    if (error || !data) {
      return apiError('Gagal menambahkan anggota baru.', 500);
    }

    let isExempt = false;
    if (parsed.data.geofenceExempt) {
      const policy = await loadAttendancePolicy();
      if (!policy.geofenceExemptEmployeeIds.includes(data.id as string)) {
        policy.geofenceExemptEmployeeIds.push(data.id as string);
        await saveAttendancePolicy(policy);
      }
      isExempt = true;
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk(
      toEmployeeAdmin(
        data as EmployeeRow,
        isExempt ? new Set([data.id as string]) : undefined
      ),
      201
    );
  } catch (err) {
    console.error('POST /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat menyimpan anggota baru.', 500);
  }
}

export async function PATCH(request: Request) {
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

  const parsed = updateEmployeeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data pembaruan anggota tidak valid.',
      400
    );
  }

  const updates: Record<string, string | boolean> = {};
  if (parsed.data.fullName !== undefined) {
    const cleanName = normalizePersonText(parsed.data.fullName);
    if (cleanName.length < 2 || !isAllowedPersonName(cleanName)) {
      return apiError(PERSON_NAME_RULE_MESSAGE, 400);
    }
    updates.full_name = cleanName;
  }
  if (parsed.data.position !== undefined) {
    const cleanPosition = normalizePersonText(parsed.data.position);
    if (cleanPosition.length < 2) {
      return apiError('Jabatan minimal 2 karakter.', 400);
    }
    updates.position = cleanPosition;
  }
  if (parsed.data.isActive !== undefined) {
    updates.is_active = parsed.data.isActive;
  }

  const hasExemptChange = parsed.data.geofenceExempt !== undefined;

  if (Object.keys(updates).length === 0 && !hasExemptChange) {
    return apiError('Tidak ada perubahan data yang dikirim.', 400);
  }

  try {
    const adminClient = createAdminSupabaseClient();

    if (typeof updates.full_name === 'string') {
      const existing = await findEmployeeByNormalizedName(
        adminClient,
        updates.full_name
      );
      if (existing.error) {
        return apiError('Gagal memeriksa data anggota.', 500);
      }
      if (existing.data && existing.data.id !== parsed.data.id) {
        return apiError(
          `Anggota dengan nama "${existing.data.full_name}" sudah terdaftar.`,
          409
        );
      }
    }

    const { data, error } =
      Object.keys(updates).length > 0
        ? await adminClient
            .from('employees')
            .update(updates)
            .eq('id', parsed.data.id)
            .select('id, full_name, position, is_active, created_at, updated_at')
            .maybeSingle()
        : await adminClient
            .from('employees')
            .select('id, full_name, position, is_active, created_at, updated_at')
            .eq('id', parsed.data.id)
            .maybeSingle();

    if (error) {
      return apiError('Gagal memperbarui data anggota.', 500);
    }

    if (!data) {
      return apiError('Anggota tidak ditemukan.', 404);
    }

    const policy = await loadAttendancePolicy();
    if (hasExemptChange) {
      const nextSet = new Set(policy.geofenceExemptEmployeeIds);
      if (parsed.data.geofenceExempt) {
        nextSet.add(parsed.data.id);
      } else {
        nextSet.delete(parsed.data.id);
      }
      policy.geofenceExemptEmployeeIds = Array.from(nextSet);
      await saveAttendancePolicy(policy);
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk(
      toEmployeeAdmin(
        data as EmployeeRow,
        new Set(policy.geofenceExemptEmployeeIds)
      )
    );
  } catch (err) {
    console.error('PATCH /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat memperbarui data anggota.', 500);
  }
}

export async function DELETE(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const parsed = deleteSchema.safeParse({ id: searchParams.get('id') });
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'ID anggota tidak valid.',
      400
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const { error } = await adminClient
      .from('employees')
      .delete()
      .eq('id', parsed.data.id);

    if (error) {
      if (error.code === '23503') {
        return apiError(
          'Anggota sudah memiliki riwayat absensi sehingga tidak dapat dihapus permanen. Gunakan tombol Nonaktifkan sebagai gantinya.',
          409
        );
      }
      return apiError('Gagal menghapus data anggota.', 500);
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk({ deletedId: parsed.data.id });
  } catch (err) {
    console.error('DELETE /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat menghapus anggota.', 500);
  }
}
