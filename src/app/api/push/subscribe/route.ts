import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import {
  removePushSubscriber,
  upsertPushSubscriber,
} from '@/lib/push/pushStore';
import {
  attachEmployeeSessionCookie,
  resolveVerifiedEmployeeForDevice,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { isAllowedPushEndpoint } from '@/lib/security/pushEndpoint';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const subscribeSchema = z.object({
  subscription: z.object({
    endpoint: z
      .string()
      .trim()
      .url('Endpoint notifikasi tidak valid.')
      .refine((v) => isAllowedPushEndpoint(v), {
        message: 'Endpoint notifikasi bukan dari layanan Web Push resmi.',
      }),
    keys: z.object({
      p256dh: z.string().trim().min(10, 'Kunci p256dh tidak valid.'),
      auth: z.string().trim().min(6, 'Kunci auth tidak valid.'),
    }),
  }),
  employeeId: z.string().uuid().nullable().optional(),
  employeeName: z.string().trim().max(120).nullable().optional(),
  deviceHash: z.string().trim().max(128).nullable().optional(),
});

const deleteSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .url('Endpoint notifikasi tidak valid.')
    .refine((v) => isAllowedPushEndpoint(v), {
      message: 'Endpoint notifikasi tidak valid.',
    }),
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
  const rate = checkRateLimit(`push_sub:${ip}`, 30, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError('Terlalu banyak permintaan. Coba lagi sebentar.', 429, {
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

  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data langganan notifikasi tidak valid.',
      400,
      NO_STORE
    );
  }

  try {
    let verifiedEmployeeId: string | null = null;
    let verifiedEmployeeName: string | null = null;
    let upgradedToken: string | null = null;

    if (isSupabaseAdminConfigured()) {
      const adminClient = createAdminSupabaseClient();
      const verified = await resolveVerifiedEmployeeForDevice(
        adminClient,
        request
      );
      if (verified) {
        verifiedEmployeeId = verified.employee.id;
        verifiedEmployeeName = verified.employee.full_name;
        upgradedToken = verified.upgradedToken;
      }
    }

    const res = await upsertPushSubscriber({
      endpoint: parsed.data.subscription.endpoint,
      keys: parsed.data.subscription.keys,
      employeeId: verifiedEmployeeId,
      employeeName: verifiedEmployeeName,
    });
    const response = apiOk(res, 200, NO_STORE);
    return upgradedToken
      ? attachEmployeeSessionCookie(response, upgradedToken)
      : response;
  } catch (err) {
    console.error('POST /api/push/subscribe error:', err);
    return apiError('Gagal menyimpan pengingat notifikasi.', 500, NO_STORE);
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

  if (!isSupabaseAdminConfigured()) {
    return apiError('Konfigurasi Supabase belum diatur.', 503, NO_STORE);
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`push_unsub:${ip}`, 20, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError('Terlalu banyak permintaan. Coba lagi sebentar.', 429, {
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

  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Endpoint tidak valid.',
      400,
      NO_STORE
    );
  }

  try {
    const res = await removePushSubscriber(parsed.data.endpoint);
    return apiOk(res, 200, NO_STORE);
  } catch (err) {
    console.error('DELETE /api/push/subscribe error:', err);
    return apiError('Gagal menonaktifkan notifikasi.', 500, NO_STORE);
  }
}
