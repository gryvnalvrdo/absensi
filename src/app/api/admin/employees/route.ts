import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { fetchLatestEmployeeOffices } from '@/lib/attendance/employeeOfficeHistory';
import {
  loadAttendancePolicy,
  loadAttendancePolicyWithVersion,
  saveAttendancePolicy,
} from '@/lib/attendance/policyStore';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { paginateList, parseOptionalPagination } from '@/lib/pagination';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { ConfigVersionConflictError } from '@/lib/supabase/configDocumentStore';
import {
  findEmployeeByNormalizedName,
  isAllowedPersonName,
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
  normalizePersonText,
  PERSON_NAME_RULE_MESSAGE,
  validateAdminEmployeePositionInput,
} from '@/lib/supabase/employeeLookup';
import { isMissingOfficeIdColumnError } from '@/lib/supabase/employeeOfficeColumn';
import { fetchAllRows } from '@/lib/supabase/pagination';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import { shiftIsoDateString } from '@/lib/telegram/security';
import type { EmployeeAdmin } from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const requiredStartDateSchema = z.iso.date('Tanggal mulai wajib absen tidak valid.')
  .refine((date) => date >= '0001-01-01', 'Tahun mulai wajib absen tidak valid.')
  .nullable()
  .optional();
const officeIdSchema = z
  .string()
  .trim()
  .max(64, 'ID kantor maksimal 64 karakter.')
  .nullable()
  .optional();
const employeeBaseColumns =
  'id, full_name, position, is_active, required_start_date, created_at, updated_at';
const employeeColumnsWithOffice = `${employeeBaseColumns}, office_id`;

const createEmployeeSchema = z.object({
  requiredStartDate: requiredStartDateSchema,
  officeId: officeIdSchema,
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
  officeId: officeIdSchema,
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
  expectedUpdatedAt: z.string().trim().max(64).optional(),
});

const deleteSchema = z.object({
  id: z.string().uuid('ID anggota tidak valid.'),
});

interface EmployeeRow {
  id: string;
  full_name: string;
  position: string;
  office_id?: string | null;
  is_active: boolean;
  required_start_date: string | null;
  created_at: string;
  updated_at: string;
}

function toEmployeeAdmin(
  row: EmployeeRow,
  exemptSet: Set<string>,
  validOfficeIds?: Set<string>,
  detectedOfficeId?: string | null,
  detectedOfficeName?: string | null
): EmployeeAdmin {
  const officeId =
    row.office_id && (!validOfficeIds || validOfficeIds.has(row.office_id))
      ? row.office_id
      : null;
  return {
    id: row.id,
    full_name: row.full_name,
    position: row.position,
    office_id: officeId,
    detected_office_id: officeId ?? detectedOfficeId ?? null,
    detected_office_name: detectedOfficeName ?? null,
    is_active: row.is_active,
    required_start_date: row.required_start_date,
    geofence_exempt: exemptSet.has(row.id),
    needs_position: isEmployeePositionUnset(row.position),
    needs_full_name: needsEmployeeFullNameInput(row.full_name, row.position),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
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

  try {
    const adminClient = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const includeMeta = searchParams.get('includeMeta') === '1';
    const paginationParams = parseOptionalPagination(searchParams, 50, 200);
    const search = (searchParams.get('search') ?? '').trim().toLowerCase();
    const statusFilter = searchParams.get('status') ?? 'all';
    const officeFilter = (searchParams.get('office') ?? 'all').trim() || 'all';

    let officeAssignmentSupported = true;
    const [primaryResult, policy, settings] = await Promise.all([
      fetchAllRows<EmployeeRow>((from, to) =>
        adminClient
          .from('employees')
          .select(employeeColumnsWithOffice)
          .order('is_active', { ascending: false })
          .order('full_name', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      ),
      loadAttendancePolicy(),
      fetchAppSettings(),
    ]);

    const tz = normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const todayDate = getLocalDateTimeParts(new Date(), tz).dateStr;
    const historyFromDate = shiftIsoDateString(todayDate, -60);
    const { officesByEmpId: historyOfficeByEmpId } =
      await fetchLatestEmployeeOffices(
        adminClient,
        historyFromDate,
        todayDate,
        policy.officeLocations
      );

    let finalData = primaryResult.data;
    let finalError = primaryResult.error;

    if (finalError && isMissingOfficeIdColumnError(finalError)) {
      officeAssignmentSupported = false;
      const fallbackResult = await fetchAllRows<EmployeeRow>((from, to) =>
        adminClient
          .from('employees')
          .select(employeeBaseColumns)
          .order('is_active', { ascending: false })
          .order('full_name', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      );
      finalData = fallbackResult.data;
      finalError = fallbackResult.error;
    }

    if (finalError) {
      return apiError('Gagal memuat data anggota.', 500, NO_STORE);
    }

    const exemptSet = new Set(policy.geofenceExemptEmployeeIds);
    const officeNameById = new Map(
      policy.officeLocations.map((o) => [o.id, o.name])
    );
    const validOfficeIds = new Set(officeNameById.keys());
    const list = finalData.map((row) => {
      const assignedOfficeId =
        row.office_id && validOfficeIds.has(row.office_id)
          ? row.office_id
          : null;
      const assignedOfficeName = assignedOfficeId
        ? officeNameById.get(assignedOfficeId)!
        : null;
      const historyOffice = historyOfficeByEmpId.get(row.id) ?? null;
      const detectedOfficeId = assignedOfficeId ?? historyOffice?.officeId ?? null;
      const detectedOfficeName =
        assignedOfficeName ?? historyOffice?.officeName ?? null;
      return toEmployeeAdmin(
        row,
        exemptSet,
        validOfficeIds,
        detectedOfficeId,
        detectedOfficeName
      );
    });

    if (includeMeta) {
      const scopedList = list.filter((emp) => {
        if (statusFilter === 'active' && !emp.is_active) return false;
        if (statusFilter === 'inactive' && emp.is_active) return false;
        if (
          officeFilter === 'unassigned' &&
          (emp.office_id || emp.detected_office_id)
        ) {
          return false;
        }
        if (
          officeFilter !== 'all' &&
          officeFilter !== 'unassigned' &&
          emp.office_id !== officeFilter &&
          emp.detected_office_id !== officeFilter
        ) {
          return false;
        }
        if (!search) return true;
        return (
          emp.full_name.toLowerCase().includes(search) ||
          emp.position.toLowerCase().includes(search)
        );
      });
      const paginated = paginateList(scopedList, paginationParams);

      return apiOk(
        {
          employees: paginated.items,
          pagination: paginated.pagination,
          offices: policy.officeLocations.map((o) => ({
            id: o.id,
            name: o.name,
            enabled: o.enabled,
          })),
          officeAssignmentSupported,
        },
        200,
        NO_STORE
      );
    }

    return apiOk(list, 200, NO_STORE);
  } catch (err) {
    console.error('GET /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat memuat daftar anggota.', 500, NO_STORE);
  }
}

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

  const parsed = createEmployeeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data anggota baru tidak valid.',
      400,
      NO_STORE
    );
  }

  const cleanName = normalizePersonText(parsed.data.fullName);
  const posCheck = validateAdminEmployeePositionInput(parsed.data.position);

  if (cleanName.length < 2 || !isAllowedPersonName(cleanName)) {
    return apiError(PERSON_NAME_RULE_MESSAGE, 400, NO_STORE);
  }
  if (!posCheck.valid) {
    return apiError(posCheck.error, 400, NO_STORE);
  }
  const cleanPosition = posCheck.value;

  try {
    const adminClient = createAdminSupabaseClient();
    const normalizedOfficeId =
      typeof parsed.data.officeId === 'string' && parsed.data.officeId.length > 0
        ? parsed.data.officeId
        : null;

    let policyWithVersion: Awaited<ReturnType<typeof loadAttendancePolicyWithVersion>> | null = null;
    if (normalizedOfficeId || parsed.data.geofenceExempt === true) {
      policyWithVersion = await loadAttendancePolicyWithVersion({ strictRead: true });
      if (
        normalizedOfficeId &&
        !policyWithVersion.policy.officeLocations.some((o) => o.id === normalizedOfficeId)
      ) {
        return apiError('Lokasi kantor yang dipilih tidak ditemukan.', 400, NO_STORE);
      }
    }

    const existing = await findEmployeeByNormalizedName(adminClient, cleanName);
    if (existing.error) {
      return apiError('Gagal memeriksa data anggota.', 500, NO_STORE);
    }
    if (existing.data) {
      return apiError(
        `Anggota dengan nama "${existing.data.full_name}" sudah terdaftar.`,
        409,
        NO_STORE
      );
    }

    let insertResult = await adminClient
      .from('employees')
      .insert({
        full_name: cleanName,
        position: cleanPosition,
        required_start_date: parsed.data.requiredStartDate ?? null,
        ...(normalizedOfficeId ? { office_id: normalizedOfficeId } : {}),
      })
      .select(employeeColumnsWithOffice)
      .single();

    if (insertResult.error && isMissingOfficeIdColumnError(insertResult.error)) {
      if (normalizedOfficeId) {
        return apiError(
          'Kolom penempatan kantor belum diaktifkan di database (migrasi 007 belum dijalankan).',
          400,
          NO_STORE
        );
      }
      insertResult = await adminClient
        .from('employees')
        .insert({
          full_name: cleanName,
          position: cleanPosition,
          required_start_date: parsed.data.requiredStartDate ?? null,
        })
        .select(employeeBaseColumns)
        .single();
    }

    const { data, error } = insertResult;

    if (error || !data) {
      return apiError('Gagal menambahkan anggota baru.', 500, NO_STORE);
    }

    const exemptSet = new Set<string>();
    if (parsed.data.geofenceExempt === true) {
      const { policy, version } =
        policyWithVersion ?? (await loadAttendancePolicyWithVersion({ strictRead: true }));
      const nextIds = Array.from(
        new Set([...policy.geofenceExemptEmployeeIds, data.id as string])
      );
      try {
        await saveAttendancePolicy(
          {
            ...policy,
            geofenceExemptEmployeeIds: nextIds,
          },
          { expectedVersion: version }
        );
      } catch (policyErr) {
        // Kompensasi atomik lintas penyimpanan agar karyawan baru tidak tertinggal tanpa status Bebas Lokasi
        await adminClient.from('employees').delete().eq('id', data.id as string);
        throw policyErr;
      }
      exemptSet.add(data.id as string);
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk(toEmployeeAdmin(data as EmployeeRow, exemptSet), 201, NO_STORE);
  } catch (err) {
    if (err instanceof ConfigVersionConflictError) {
      return apiError(err.message, 409, NO_STORE);
    }
    console.error('POST /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat menyimpan anggota baru.', 500, NO_STORE);
  }
}

export async function PATCH(request: Request) {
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

  const parsed = updateEmployeeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data pembaruan anggota tidak valid.',
      400,
      NO_STORE
    );
  }

  const updates: Record<string, string | boolean | null> = {};
  if (parsed.data.requiredStartDate !== undefined) {
    updates.required_start_date = parsed.data.requiredStartDate;
  }
  let requestedOfficeId: string | null | undefined = undefined;
  if (parsed.data.officeId !== undefined) {
    requestedOfficeId =
      typeof parsed.data.officeId === 'string' && parsed.data.officeId.length > 0
        ? parsed.data.officeId
        : null;
    updates.office_id = requestedOfficeId;
  }
  if (parsed.data.fullName !== undefined) {
    const cleanName = normalizePersonText(parsed.data.fullName);
    if (cleanName.length < 2 || !isAllowedPersonName(cleanName)) {
      return apiError(PERSON_NAME_RULE_MESSAGE, 400, NO_STORE);
    }
    updates.full_name = cleanName;
  }
  if (parsed.data.position !== undefined) {
    const posCheck = validateAdminEmployeePositionInput(parsed.data.position);
    if (!posCheck.valid) {
      return apiError(posCheck.error, 400, NO_STORE);
    }
    updates.position = posCheck.value;
  }
  if (parsed.data.isActive !== undefined) {
    updates.is_active = parsed.data.isActive;
  }

  if (
    Object.keys(updates).length === 0 &&
    parsed.data.geofenceExempt === undefined
  ) {
    return apiError('Tidak ada perubahan data yang dikirim.', 400, NO_STORE);
  }

  try {
    const adminClient = createAdminSupabaseClient();

    let policyWithVersion: Awaited<ReturnType<typeof loadAttendancePolicyWithVersion>> | null = null;
    if (typeof requestedOfficeId === 'string' || parsed.data.geofenceExempt !== undefined) {
      policyWithVersion = await loadAttendancePolicyWithVersion({ strictRead: true });
      if (
        typeof requestedOfficeId === 'string' &&
        !policyWithVersion.policy.officeLocations.some((o) => o.id === requestedOfficeId)
      ) {
        return apiError('Lokasi kantor yang dipilih tidak ditemukan.', 400, NO_STORE);
      }
    }

    if (typeof updates.full_name === 'string') {
      const existing = await findEmployeeByNormalizedName(
        adminClient,
        updates.full_name
      );
      if (existing.error) {
        return apiError('Gagal memeriksa data anggota.', 500, NO_STORE);
      }
      if (existing.data && existing.data.id !== parsed.data.id) {
        return apiError(
          `Anggota dengan nama "${existing.data.full_name}" sudah terdaftar.`,
          409,
          NO_STORE
        );
      }
    }

    // Baca versi saat ini terlebih dahulu untuk optimistic locking (BUG-02)
    let officeSupportedForRow = true;
    let currentRes = await adminClient
      .from('employees')
      .select(employeeColumnsWithOffice)
      .eq('id', parsed.data.id)
      .maybeSingle<EmployeeRow>();

    if (currentRes.error && isMissingOfficeIdColumnError(currentRes.error)) {
      officeSupportedForRow = false;
      if (requestedOfficeId) {
        return apiError(
          'Kolom penempatan kantor belum diaktifkan di database (migrasi 007 belum dijalankan).',
          400,
          NO_STORE
        );
      }
      currentRes = await adminClient
        .from('employees')
        .select(employeeBaseColumns)
        .eq('id', parsed.data.id)
        .maybeSingle<EmployeeRow>();
    }

    if (currentRes.error) {
      return apiError('Gagal memeriksa data anggota saat ini.', 500, NO_STORE);
    }
    const previousRow = currentRes.data;
    if (!previousRow) {
      return apiError('Anggota tidak ditemukan.', 404, NO_STORE);
    }

    if (
      parsed.data.expectedUpdatedAt &&
      previousRow.updated_at !== parsed.data.expectedUpdatedAt
    ) {
      return apiError(
        'Data anggota ini baru saja diubah oleh admin lain atau di tab lain. Muat ulang daftar sebelum menyimpan.',
        409,
        NO_STORE
      );
    }

    const cleanUpdates = { ...updates };
    if (!officeSupportedForRow) {
      delete cleanUpdates.office_id;
    }

    let updatedRow: EmployeeRow = previousRow;
    if (Object.keys(cleanUpdates).length > 0) {
      const cols = officeSupportedForRow
        ? employeeColumnsWithOffice
        : employeeBaseColumns;
      const updateRes = await adminClient
        .from('employees')
        .update(cleanUpdates)
        .eq('id', parsed.data.id)
        .eq('updated_at', previousRow.updated_at)
        .select(cols)
        .maybeSingle<EmployeeRow>();

      if (updateRes.error) {
        return apiError('Gagal memperbarui data anggota.', 500, NO_STORE);
      }
      if (!updateRes.data) {
        return apiError(
          'Data anggota ini baru saja berubah di tempat lain. Muat ulang halaman lalu coba lagi.',
          409,
          NO_STORE
        );
      }
      updatedRow = updateRes.data;
    }

    let exemptSet: Set<string>;
    if (parsed.data.geofenceExempt !== undefined) {
      const { policy, version } =
        policyWithVersion ??
        (await loadAttendancePolicyWithVersion({ strictRead: true }));
      const nextIds = parsed.data.geofenceExempt
        ? Array.from(
            new Set([...policy.geofenceExemptEmployeeIds, parsed.data.id])
          )
        : policy.geofenceExemptEmployeeIds.filter(
            (id) => id !== parsed.data.id
          );
      try {
        await saveAttendancePolicy(
          {
            ...policy,
            geofenceExemptEmployeeIds: nextIds,
          },
          { expectedVersion: version }
        );
      } catch (policyErr) {
        // Kompensasi atomik bila simpan policy gagal (mis. konflik versi 409)
        if (Object.keys(cleanUpdates).length > 0) {
          const rollbackUpdates: Record<string, string | boolean | null> = {};
          if (cleanUpdates.full_name !== undefined) {
            rollbackUpdates.full_name = previousRow.full_name;
          }
          if (cleanUpdates.position !== undefined) {
            rollbackUpdates.position = previousRow.position;
          }
          if (cleanUpdates.is_active !== undefined) {
            rollbackUpdates.is_active = previousRow.is_active;
          }
          if (cleanUpdates.required_start_date !== undefined) {
            rollbackUpdates.required_start_date = previousRow.required_start_date;
          }
          if (officeSupportedForRow && cleanUpdates.office_id !== undefined) {
            rollbackUpdates.office_id = previousRow.office_id ?? null;
          }
          if (Object.keys(rollbackUpdates).length > 0) {
            await adminClient
              .from('employees')
              .update(rollbackUpdates)
              .eq('id', parsed.data.id);
          }
        }
        throw policyErr;
      }
      exemptSet = new Set(nextIds);
    } else {
      const policy = await loadAttendancePolicy();
      exemptSet = new Set(policy.geofenceExemptEmployeeIds);
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk(toEmployeeAdmin(updatedRow, exemptSet), 200, NO_STORE);
  } catch (err) {
    if (err instanceof ConfigVersionConflictError) {
      return apiError(err.message, 409, NO_STORE);
    }
    console.error('PATCH /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat memperbarui data anggota.', 500, NO_STORE);
  }
}

export async function DELETE(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const parsed = deleteSchema.safeParse({ id: searchParams.get('id') });
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'ID anggota tidak valid.',
      400,
      NO_STORE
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
          409,
          NO_STORE
        );
      }
      return apiError('Gagal menghapus data anggota.', 500, NO_STORE);
    }

    try {
      const { policy, version } = await loadAttendancePolicyWithVersion({
        strictRead: true,
      });
      if (policy.geofenceExemptEmployeeIds.includes(parsed.data.id)) {
        await saveAttendancePolicy(
          {
            ...policy,
            geofenceExemptEmployeeIds: policy.geofenceExemptEmployeeIds.filter(
              (id) => id !== parsed.data.id
            ),
          },
          { expectedVersion: version }
        );
      }
    } catch (policyErr) {
      console.warn(
        '[admin/employees] failed to clean geofenceExemptEmployeeIds on delete:',
        policyErr
      );
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk({ deletedId: parsed.data.id }, 200, NO_STORE);
  } catch (err) {
    console.error('DELETE /api/admin/employees error:', err);
    return apiError('Terjadi kesalahan saat menghapus anggota.', 500, NO_STORE);
  }
}
