import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
} from '@/lib/attendance/personName';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import {
  attachDeviceCookie,
  findEmployeeBoundToDevice,
  normalizeClientDeviceHash,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import type { EmployeePublic } from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const identifySchema = z.object({
  deviceHash: z.string().trim().min(12).max(128),
});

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
  const rate = checkRateLimit(`identify:${ip}`, 30, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError('Terlalu banyak permintaan. Coba sebentar lagi.', 429, {
      ...NO_STORE,
      'Retry-After': String(rate.retryAfterSeconds),
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400, NO_STORE);
  }

  const parsed = identifySchema.safeParse(body);
  if (!parsed.success) {
    return apiError('Identitas perangkat tidak valid.', 400, NO_STORE);
  }

  const clientHash = normalizeClientDeviceHash(parsed.data.deviceHash);
  if (!clientHash) {
    return apiError('Identitas perangkat tidak valid.', 400, NO_STORE);
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);
    const existingCookieId = isNew ? null : cookieId;

    const bound = await findEmployeeBoundToDevice(
      adminClient,
      clientHash,
      existingCookieId
    );

    const boundEmployee: EmployeePublic | null = bound
      ? {
          id: bound.id,
          full_name: bound.full_name,
          position: bound.position,
          geofence_exempt: false,
          needs_position: isEmployeePositionUnset(bound.position),
          needs_full_name: needsEmployeeFullNameInput(
            bound.full_name,
            bound.position
          ),
          bound_device: true,
          bound_to_other_device: false,
        }
      : null;

    const res = apiOk({ boundEmployee }, 200, NO_STORE);
    return isNew ? attachDeviceCookie(res, cookieId) : res;
  } catch (err) {
    console.error('POST /api/attendance/identify error:', err);
    return apiError('Gagal memeriksa perangkat terdaftar.', 500, NO_STORE);
  }
}
