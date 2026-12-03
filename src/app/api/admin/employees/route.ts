import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { requireAdmin } from '@/lib/security/authGuard';
import { hashPin } from '@/lib/security/pinHash';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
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
  pin: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'PIN harus terdiri dari 4 digit angka.')
    .optional(),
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
  pin: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'PIN harus terdiri dari 4 digit angka.')
    .optional(),
  clearPin: z.boolean().optional(),
});

const deleteSchema = z.object({
  id: z.string().uuid('ID anggota tidak valid.'),
});

interface EmployeeRow {
  id: string;
  full_name: string;
  position: string;
  pin_hash: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

function toEmployeeAdmin(row: EmployeeRow): EmployeeAdmin {
  return {
    id: row.id,
    full_name: row.full_name,
    position: row.position,
    is_active: row.is_active,
    has_pin: Boolean(row.pin_hash),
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
    const { data, error } = await adminClient
      .from('employees')
      .select('id, full_name, position, pin_hash, is_active, created_at, updated_at')
      .order('is_active', { ascending: false })
      .order('full_name', { ascending: true });

    if (error) {
      return apiError('Gagal memuat data anggota.', 500);
    }

    return apiOk(((data ?? []) as EmployeeRow[]).map(toEmployeeAdmin));
  } catch (err) {
    console.error('GET /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat memuat daftar anggota.', 500);
  }
}

export async function POST(request: Request) {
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

  try {
    const adminClient = createAdminSupabaseClient();
    const { data, error } = await adminClient
      .from('employees')
      .insert({
        full_name: parsed.data.fullName,
        position: parsed.data.position,
        pin_hash: parsed.data.pin ? hashPin(parsed.data.pin) : null,
      })
      .select('id, full_name, position, pin_hash, is_active, created_at, updated_at')
      .single();

    if (error || !data) {
      return apiError('Gagal menambahkan anggota baru.', 500);
    }

    return apiOk(toEmployeeAdmin(data as EmployeeRow), 201);
  } catch (err) {
    console.error('POST /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat menyimpan anggota baru.', 500);
  }
}

export async function PATCH(request: Request) {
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
  if (parsed.data.fullName !== undefined) {
    updates.full_name = parsed.data.fullName;
  }
  if (parsed.data.position !== undefined) {
    updates.position = parsed.data.position;
  }
  if (parsed.data.isActive !== undefined) {
    updates.is_active = parsed.data.isActive;
  }
  if (parsed.data.clearPin) {
    updates.pin_hash = null;
  } else if (parsed.data.pin !== undefined) {
    updates.pin_hash = hashPin(parsed.data.pin);
  }

  if (Object.keys(updates).length === 0) {
    return apiError('Tidak ada perubahan data yang dikirim.', 400);
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const { data, error } = await adminClient
      .from('employees')
      .update(updates)
      .eq('id', parsed.data.id)
      .select('id, full_name, position, pin_hash, is_active, created_at, updated_at')
      .maybeSingle();

    if (error) {
      return apiError('Gagal memperbarui data anggota.', 500);
    }

    if (!data) {
      return apiError('Anggota tidak ditemukan.', 404);
    }

    return apiOk(toEmployeeAdmin(data as EmployeeRow));
  } catch (err) {
    console.error('PATCH /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat memperbarui data anggota.', 500);
  }
}

export async function DELETE(request: Request) {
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

    return apiOk({ deletedId: parsed.data.id });
  } catch (err) {
    console.error('DELETE /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat menghapus anggota.', 500);
  }
}
