import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import {
  removePushSubscriber,
  upsertPushSubscriber,
} from '@/lib/push/pushStore';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';

const subscribeSchema = z.object({
  subscription: z.object({
    endpoint: z
      .string()
      .trim()
      .url('Endpoint notifikasi tidak valid.')
      .refine((v) => v.startsWith('https://'), {
        message: 'Endpoint notifikasi harus menggunakan HTTPS.',
      }),
    keys: z.object({
      p256dh: z.string().trim().min(10, 'Kunci p256dh tidak valid.'),
      auth: z.string().trim().min(6, 'Kunci auth tidak valid.'),
    }),
  }),
  employeeId: z.string().uuid().nullable().optional(),
  employeeName: z.string().trim().max(120).nullable().optional(),
});

const deleteSchema = z.object({
  endpoint: z.string().trim().url('Endpoint notifikasi tidak valid.'),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return apiError('Konfigurasi Supabase belum diatur.', 503);
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`push_sub:${ip}`, 30, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError('Terlalu banyak permintaan. Coba lagi sebentar.', 429, {
      'Retry-After': String(rate.retryAfterSeconds),
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400);
  }

  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data langganan notifikasi tidak valid.',
      400
    );
  }

  try {
    const res = await upsertPushSubscriber({
      endpoint: parsed.data.subscription.endpoint,
      keys: parsed.data.subscription.keys,
      employeeId: parsed.data.employeeId,
      employeeName: parsed.data.employeeName,
    });
    return apiOk(res);
  } catch (err) {
    console.error('POST /api/push/subscribe error:', err);
    return apiError('Gagal menyimpan pengingat notifikasi.', 500);
  }
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return apiError('Konfigurasi Supabase belum diatur.', 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400);
  }

  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Endpoint tidak valid.',
      400
    );
  }

  try {
    const res = await removePushSubscriber(parsed.data.endpoint);
    return apiOk(res);
  } catch (err) {
    console.error('DELETE /api/push/subscribe error:', err);
    return apiError('Gagal menonaktifkan notifikasi.', 500);
  }
}
