import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  isAllowedPersonName,
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
  normalizePersonText,
  PERSON_NAME_RULE_MESSAGE,
} from '@/lib/attendance/personName';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import {
  attachDeviceCookie,
  extractBoundDeviceToken,
  findEmployeeBoundToDevice,
  normalizeClientDeviceHash,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import {
  hashCookieForProof,
  verifyLocationToken,
} from '@/lib/security/signedProofs';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import type { EmployeePublic } from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const lookupSchema = z.object({
  query: z
    .string()
    .trim()
    .min(3, 'Ketik minimal 3 huruf nama Anda.')
    .max(60, 'Pencarian nama maksimal 60 karakter.'),
  locationToken: z.string().trim().max(1024).optional(),
  deviceHash: z.string().trim().max(128).optional(),
});

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function toEmployeeLookupPublic(
  row: {
    id: string;
    full_name: string;
    position: string;
    pin_hash: string | null;
  },
  isOwner: boolean,
  isBoundOther: boolean
): EmployeePublic {
  return {
    id: row.id,
    full_name: row.full_name,
    position: row.position,
    geofence_exempt: false,
    needs_position: isEmployeePositionUnset(row.position),
    needs_full_name: needsEmployeeFullNameInput(row.full_name, row.position),
    bound_device: isOwner,
    bound_to_other_device: isBoundOther,
  };
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return apiError('Konfigurasi Supabase belum diatur.', 503, NO_STORE);
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`lookup_emp:${ip}`, 15, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak pencarian nama. Tunggu sebentar lalu coba lagi.',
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

  const parsed = lookupSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Kata kunci pencarian tidak valid.',
      400,
      NO_STORE
    );
  }

  const cleanQuery = normalizePersonText(parsed.data.query);
  if (cleanQuery.length < 3 || !isAllowedPersonName(cleanQuery)) {
    return apiError(
      cleanQuery.length < 3
        ? 'Ketik minimal 3 huruf nama Anda.'
        : PERSON_NAME_RULE_MESSAGE,
      400,
      NO_STORE
    );
  }

  try {
    const [policy] = await Promise.all([loadAttendancePolicy()]);
    const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);
    const existingCookieId = isNew ? null : cookieId;
    const clientHash = normalizeClientDeviceHash(parsed.data.deviceHash);

    if (policy.enforceGeofence) {
      const validLocation = verifyLocationToken(
        parsed.data.locationToken,
        hashCookieForProof(existingCookieId)
      );
      if (!validLocation) {
        return apiError(
          'Verifikasi lokasi di area kantor diperlukan sebelum mencari nama.',
          403,
          NO_STORE
        );
      }
    }

    const adminClient = createAdminSupabaseClient();
    const boundEmployee = await findEmployeeBoundToDevice(
      adminClient,
      clientHash,
      existingCookieId
    );
    if (boundEmployee) {
      const res = apiOk(
        {
          employees: [toEmployeeLookupPublic(boundEmployee, true, false)],
          deviceAlreadyBound: true,
        },
        200,
        NO_STORE
      );
      return isNew ? attachDeviceCookie(res, cookieId) : res;
    }

    const escaped = escapeIlikePattern(cleanQuery);
    const { data, error } = await adminClient
      .from('employees')
      .select('id, full_name, position, pin_hash')
      .eq('is_active', true)
      .or('pin_hash.is.null,pin_hash.not.like.dev:%')
      .ilike('full_name', `%${escaped}%`)
      .order('full_name', { ascending: true })
      .limit(10);

    if (error) {
      return apiError('Gagal mencari data karyawan.', 500, NO_STORE);
    }

    const employees: EmployeePublic[] = (data ?? [])
      .filter((row) => {
        const typed = row as { pin_hash: string | null };
        return !extractBoundDeviceToken(typed.pin_hash);
      })
      .slice(0, 3)
      .map((row) => {
        const typed = row as {
          id: string;
          full_name: string;
          position: string;
          pin_hash: string | null;
        };
        return toEmployeeLookupPublic(typed, false, false);
      });

    const res = apiOk(
      {
        employees,
        deviceAlreadyBound: false,
      },
      200,
      NO_STORE
    );
    return isNew ? attachDeviceCookie(res, cookieId) : res;
  } catch (err) {
    console.error('POST /api/attendance/lookup-employee error:', err);
    return apiError('Terjadi kesalahan saat mencari nama karyawan.', 500, NO_STORE);
  }
}
