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
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
  normalizePersonText,
  PERSON_NAME_RULE_MESSAGE,
} from '@/lib/supabase/employeeLookup';
import { fetchAllRows } from '@/lib/supabase/pagination';
import type { EmployeeAdmin } from '@/types/attendance';

const requiredStartDateSchema = z.iso.date('Tanggal mulai wajib absen tidak valid.')
  .refine((date) => date >= '0001-01-01', 'Tahun mulai wajib absen tidak valid.')
  .nullable()
  .optional();
const employeeAdminColumns =
  'id, full_name, position, is_active, required_start_date, created_at, updated_at';

const createEmployeeSchema = z.object({
  requiredStartDate: requiredStartDateSchema,
  fullName: z
    .string()
    .trim()
    .min(2, 'Nama lengkap minimal 2 karakter.')
    .max(120, 'Nama lengkap maksimal 120 karakter.'),
  position: z
    .string()
    .trim()
    .max(120, 'Jabatan maksimal 120 karakter.')
    .optional()
    .default(''),
  geofenceExempt: z.boolean().optional(),
});

const updateEmployeeSchema = z.object({
  requiredStartDate: requiredStartDateSchema,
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
    .max(120, 'Jabatan maksimal 120 karakter.')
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
  required_start_date: string | null;
  created_at: string;
  updated_at: string;
}

function toEmployeeAdmin(
  row: EmployeeRow,
  exemptSet: Set<string>
): EmployeeAdmin {
  return {
    id: row.id,
    full_name: row.full_name,
    position: row.position,
    is_active: row.is_active,
    required_start_date: row.required_start_date,
    geofence_exempt: exemptSet.has(row.id),
    needs_position: isEmployeePositionUnset(row.position),
    needs_full_name: needsEmployeeFullNameInput(row.full_name, row.position),
    has_bound_device: false,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      { 'Cache-Control': 'private, no-store' }
    );
  }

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
          .select(employeeAdminColumns)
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
  if (cleanPosition.length > 0 && cleanPosition.length < 2) {
    return apiError(
      'Jabatan minimal 2 karakter, atau kosongkan agar diisi sendiri oleh karyawan.',
      400
    );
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
        required_start_date: parsed.data.requiredStartDate ?? null,
      })
      .select(employeeAdminColumns)
      .single();

    if (error || !data) {
      return apiError('Gagal menambahkan anggota baru.', 500);
    }

    const exemptSet = new Set<string>();
    if (parsed.data.geofenceExempt === true) {
      const policy = await loadAttendancePolicy({ strictRead: true });
      const nextIds = Array.from(
        new Set([...policy.geofenceExemptEmployeeIds, data.id as string])
      );
      await saveAttendancePolicy({
        ...policy,
        geofenceExemptEmployeeIds: nextIds,
      });
      exemptSet.add(data.id as string);
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk(toEmployeeAdmin(data as EmployeeRow, exemptSet), 201);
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

  const updates: Record<string, string | boolean | null> = {};
  if (parsed.data.requiredStartDate !== undefined) {
    updates.required_start_date = parsed.data.requiredStartDate;
  }
  if (parsed.data.fullName !== undefined) {
    const cleanName = normalizePersonText(parsed.data.fullName);
    if (cleanName.length < 2 || !isAllowedPersonName(cleanName)) {
      return apiError(PERSON_NAME_RULE_MESSAGE, 400);
    }
    updates.full_name = cleanName;
  }
  if (parsed.data.position !== undefined) {
    const cleanPosition = normalizePersonText(parsed.data.position);
    if (cleanPosition.length > 0 && cleanPosition.length < 2) {
      return apiError(
        'Jabatan minimal 2 karakter, atau kosongkan agar diisi sendiri oleh karyawan.',
        400
      );
    }
    updates.position = cleanPosition;
  }
  if (parsed.data.isActive !== undefined) {
    updates.is_active = parsed.data.isActive;
  }

  if (
    Object.keys(updates).length === 0 &&
    parsed.data.geofenceExempt === undefined
  ) {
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

    const employeeQuery =
      Object.keys(updates).length > 0
        ? adminClient
            .from('employees')
            .update(updates)
            .eq('id', parsed.data.id)
            .select(employeeAdminColumns)
            .maybeSingle()
        : adminClient
            .from('employees')
            .select(employeeAdminColumns)
            .eq('id', parsed.data.id)
            .maybeSingle();

    const { data, error } = await employeeQuery;

    if (error) {
      return apiError('Gagal memperbarui data anggota.', 500);
    }

    if (!data) {
      return apiError('Anggota tidak ditemukan.', 404);
    }

    let exemptSet: Set<string>;
    if (parsed.data.geofenceExempt !== undefined) {
      const policy = await loadAttendancePolicy({ strictRead: true });
      const nextIds = parsed.data.geofenceExempt
        ? Array.from(
            new Set([...policy.geofenceExemptEmployeeIds, parsed.data.id])
          )
        : policy.geofenceExemptEmployeeIds.filter(
            (id) => id !== parsed.data.id
          );
      await saveAttendancePolicy({
        ...policy,
        geofenceExemptEmployeeIds: nextIds,
      });
      exemptSet = new Set(nextIds);
    } else {
      const policy = await loadAttendancePolicy();
      exemptSet = new Set(policy.geofenceExemptEmployeeIds);
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk(toEmployeeAdmin(data as EmployeeRow, exemptSet));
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

    try {
      const policy = await loadAttendancePolicy({ strictRead: true });
      if (policy.geofenceExemptEmployeeIds.includes(parsed.data.id)) {
        await saveAttendancePolicy({
          ...policy,
          geofenceExemptEmployeeIds: policy.geofenceExemptEmployeeIds.filter(
            (id) => id !== parsed.data.id
          ),
        });
      }
    } catch (policyErr) {
      console.warn(
        '[admin/employees] failed to clean geofenceExemptEmployeeIds on delete:',
        policyErr
      );
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk({ deletedId: parsed.data.id });
  } catch (err) {
    console.error('DELETE /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat menghapus anggota.', 500);
  }
}
