import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  ADMIN_USERNAME_DOMAIN,
  LOGIN_RATE_LIMIT_MAX,
  LOGIN_RATE_LIMIT_WINDOW_MS,
} from '@/lib/constants';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
} from '@/lib/supabase/env';
import { createServerSupabaseClient } from '@/lib/supabase/server';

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
      403
    );
  }

  if (!isSupabaseConfigured() || !isSupabaseAdminConfigured()) {
    return apiError('Konfigurasi server belum lengkap.', 503);
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(
    `admin_login:${ip}`,
    LOGIN_RATE_LIMIT_MAX,
    LOGIN_RATE_LIMIT_WINDOW_MS
  );
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit.',
      429,
      { 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400);
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data login tidak valid.',
      400
    );
  }

  const trimmed = parsed.data.identifier.trim().toLowerCase();
  const loginEmail = trimmed.includes('@')
    ? trimmed
    : `${trimmed}@${ADMIN_USERNAME_DOMAIN}`;

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: loginEmail,
      password: parsed.data.password,
    });

    if (signInError || !data.user) {
      return apiError('Username / email atau kata sandi salah.', 401);
    }

    const adminClient = createAdminSupabaseClient();
    const { data: adminRecord, error: adminErr } = await adminClient
      .from('admin_users')
      .select('user_id, full_name')
      .eq('user_id', data.user.id)
      .maybeSingle();

    if (adminErr || !adminRecord) {
      await supabase.auth.signOut();
      return apiError('Akun ini tidak memiliki akses administrator.', 401);
    }

    return apiOk({
      adminName: (adminRecord.full_name as string) || 'Admin',
    });
  } catch (err) {
    console.error('POST /api/admin/login error:', err);
    return apiError('Terjadi kesalahan saat memproses login.', 500);
  }
}
