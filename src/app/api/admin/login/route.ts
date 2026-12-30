import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  LOGIN_RATE_LIMIT_MAX,
  LOGIN_RATE_LIMIT_WINDOW_MS,
} from '@/lib/constants';
import { getAdminUsernameDomain } from '@/lib/security/adminAccount';
import { primeAdminRoleCache } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import {
  clearRateLimitKey,
  peekRateLimit,
  recordRateLimitHit,
} from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
} from '@/lib/supabase/env';
import {
  clearSupabaseAuthCookies,
  createServerSupabaseClient,
} from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(2, 'Username atau email wajib diisi.')
    .max(120),
  password: z.string().min(4, 'Kata sandi wajib diisi.').max(128),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  if (!isSupabaseConfigured() || !isSupabaseAdminConfigured()) {
    return apiError('Konfigurasi server belum lengkap.', 503, NO_STORE);
  }

  const ip = getClientIp(request);
  const ipKey = `admin_login_ip:${ip}`;
  const ipLimit = 20;
  const ipRate = peekRateLimit(ipKey, ipLimit, LOGIN_RATE_LIMIT_WINDOW_MS);
  if (!ipRate.allowed) {
    return apiError(
      'Terlalu banyak percobaan login gagal dari jaringan Anda. Coba lagi dalam 15 menit.',
      429,
      { ...NO_STORE, 'Retry-After': String(ipRate.retryAfterSeconds) }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400, NO_STORE);
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data login tidak valid.',
      400,
      NO_STORE
    );
  }

  const trimmed = parsed.data.identifier.trim().toLowerCase();
  const pairKey = `admin_login_pair:${ip}:${trimmed}`;
  const pairRate = peekRateLimit(
    pairKey,
    LOGIN_RATE_LIMIT_MAX,
    LOGIN_RATE_LIMIT_WINDOW_MS
  );
  if (!pairRate.allowed) {
    return apiError(
      'Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit.',
      429,
      { ...NO_STORE, 'Retry-After': String(pairRate.retryAfterSeconds) }
    );
  }

  const loginEmail = trimmed.includes('@')
    ? trimmed
    : `${trimmed}@${getAdminUsernameDomain()}`;

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: loginEmail,
      password: parsed.data.password,
    });

    // Batas laju dari Supabase Auth bukan berarti kata sandi salah.
    if (signInError?.status === 429) {
      console.warn('POST /api/admin/login: Supabase Auth rate limited');
      return apiError(
        'Layanan login sedang membatasi percobaan. Coba lagi beberapa menit lagi.',
        429,
        NO_STORE
      );
    }

    if (signInError || !data.user) {
      recordRateLimitHit(ipKey, ipLimit, LOGIN_RATE_LIMIT_WINDOW_MS);
      recordRateLimitHit(
        pairKey,
        LOGIN_RATE_LIMIT_MAX,
        LOGIN_RATE_LIMIT_WINDOW_MS
      );
      return apiError('Username / email atau kata sandi salah.', 401, NO_STORE);
    }

    const adminClient = createAdminSupabaseClient();
    const { data: adminRecord, error: adminErr } = await adminClient
      .from('admin_users')
      .select('user_id, full_name')
      .eq('user_id', data.user.id)
      .maybeSingle();

    if (adminErr || !adminRecord) {
      const { error: signOutErr } = await supabase.auth.signOut();
      if (signOutErr) {
        await clearSupabaseAuthCookies();
      }
      recordRateLimitHit(ipKey, ipLimit, LOGIN_RATE_LIMIT_WINDOW_MS);
      recordRateLimitHit(
        pairKey,
        LOGIN_RATE_LIMIT_MAX,
        LOGIN_RATE_LIMIT_WINDOW_MS
      );
      return apiError('Username / email atau kata sandi salah.', 401, NO_STORE);
    }

    clearRateLimitKey(pairKey);
    const adminName = (adminRecord.full_name as string) || 'Admin';
    primeAdminRoleCache(data.user.id, adminName);

    return apiOk(
      {
        adminName,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    console.error('POST /api/admin/login error:', err);
    return apiError('Terjadi kesalahan saat memproses login.', 500, NO_STORE);
  }
}
