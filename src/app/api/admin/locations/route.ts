import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import type { OfficeLocation } from '@/lib/attendance/policyConfig';
import {
  loadAttendancePolicy,
  loadAttendancePolicyWithVersion,
  saveAttendancePolicy,
} from '@/lib/attendance/policyStore';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import { isValidCoordinate } from '@/lib/geo/formatCoords';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { ConfigVersionConflictError } from '@/lib/supabase/configDocumentStore';
import { isMissingOfficeIdColumnError } from '@/lib/supabase/employeeOfficeColumn';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const createLocationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama lokasi minimal 2 karakter.')
    .max(80, 'Nama lokasi maksimal 80 karakter.'),
  latitude: z.coerce
    .number({ error: 'Latitude harus berupa angka valid.' })
    .min(-90, 'Latitude harus antara -90 dan 90.')
    .max(90, 'Latitude harus antara -90 dan 90.'),
  longitude: z.coerce
    .number({ error: 'Longitude harus berupa angka valid.' })
    .min(-180, 'Longitude harus antara -180 dan 180.')
    .max(180, 'Longitude harus antara -180 dan 180.'),
  radiusMeters: z.coerce
    .number({ error: 'Radius harus berupa angka.' })
    .int('Radius harus berupa bilangan bulat.')
    .min(5, 'Radius minimal 5 meter.')
    .max(5000, 'Radius maksimal 5000 meter.')
    .default(50),
  enabled: z.boolean().default(true),
  mapsUrl: z.string().trim().max(500).optional(),
});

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
    const policy = await loadAttendancePolicy();
    return apiOk(
      {
        officeLocations: policy.officeLocations,
        enforceGeofence: policy.enforceGeofence,
        maxGpsAccuracyMeters: policy.maxGpsAccuracyMeters,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    console.error('GET /api/admin/locations error:', err);
    return apiError('Gagal memuat daftar lokasi kantor.', 500, NO_STORE);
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

  const ip = getClientIp(request);
  const rate = checkRateLimit(`admin_locations:${ip}`, 20, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan pengelolaan lokasi. Tunggu sebentar lalu coba lagi.',
      429,
      { ...NO_STORE, 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400, NO_STORE);
  }

  const parsed = createLocationSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data lokasi tidak valid.',
      400,
      NO_STORE
    );
  }

  const { name, latitude, longitude, radiusMeters, enabled, mapsUrl } =
    parsed.data;
  if (!isValidCoordinate(latitude, longitude)) {
    return apiError('Koordinat GPS lokasi tidak valid.', 400, NO_STORE);
  }

  try {
    const { policy: current, version: expectedVersion } =
      await loadAttendancePolicyWithVersion({ strictRead: true });
    if (current.officeLocations.length >= 20) {
      return apiError(
        'Maksimal 20 titik lokasi kantor yang dapat disimpan.',
        400,
        NO_STORE
      );
    }

    const newLocation: OfficeLocation = {
      id: `kantor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      latitude,
      longitude,
      radiusMeters,
      enabled,
      mapsUrl:
        mapsUrl && mapsUrl.length > 0
          ? mapsUrl
          : `https://www.google.com/maps?q=${latitude},${longitude}`,
    };

    const saved = await saveAttendancePolicy(
      {
        ...current,
        officeLocations: [...current.officeLocations, newLocation],
        updatedAt: '',
      },
      { expectedVersion }
    );

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk(
      {
        location: newLocation,
        officeLocations: saved.officeLocations,
      },
      201,
      NO_STORE
    );
  } catch (err) {
    if (err instanceof ConfigVersionConflictError) {
      return apiError(err.message, 409, NO_STORE);
    }
    console.error('POST /api/admin/locations error:', err);
    return apiError('Gagal menambahkan lokasi kantor.', 500, NO_STORE);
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

  const ip = getClientIp(request);
  const rate = checkRateLimit(`admin_locations:${ip}`, 20, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan pengelolaan lokasi. Tunggu sebentar lalu coba lagi.',
      429,
      { ...NO_STORE, 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id')?.trim() ?? '';
  if (!id) {
    return apiError('Parameter id lokasi wajib diisi.', 400, NO_STORE);
  }

  try {
    const { policy: current, version: expectedVersion } =
      await loadAttendancePolicyWithVersion({ strictRead: true });
    const exists = current.officeLocations.some((o) => o.id === id);
    if (!exists) {
      return apiError('Lokasi kantor tidak ditemukan.', 404, NO_STORE);
    }
    if (current.officeLocations.length <= 1) {
      return apiError(
        'Minimal harus ada 1 titik lokasi kantor yang tersisa.',
        400,
        NO_STORE
      );
    }

    const nextLocations = current.officeLocations.filter((o) => o.id !== id);
    const saved = await saveAttendancePolicy(
      {
        ...current,
        officeLocations: nextLocations,
        updatedAt: '',
      },
      { expectedVersion }
    );

    try {
      const adminClient = createAdminSupabaseClient();
      const orphanCleanup = await adminClient
        .from('employees')
        .update({ office_id: null })
        .eq('office_id', id);
      if (orphanCleanup.error && !isMissingOfficeIdColumnError(orphanCleanup.error)) {
        console.warn('[admin/locations] cleanup orphan office_id failed:', orphanCleanup.error);
      }
    } catch (cleanupErr) {
      console.warn('[admin/locations] cleanup orphan office_id exception:', cleanupErr);
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk(
      {
        deletedId: id,
        officeLocations: saved.officeLocations,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    if (err instanceof ConfigVersionConflictError) {
      return apiError(err.message, 409, NO_STORE);
    }
    console.error('DELETE /api/admin/locations error:', err);
    return apiError('Gagal menghapus lokasi kantor.', 500, NO_STORE);
  }
}
