import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import { LOGIN_RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import { requireAdmin, invalidateAdminRoleCache } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { validateNewAdminPassword } from '@/lib/security/passwordPolicy';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { getSupabaseAnonKey, getSupabaseUrl } from '@/lib/supabase/env';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const changePasswordSchema = z.object({
  currentPassword: z
    .string()
    .min(4, 'Kata sandi saat ini wajib diisi.')
    .max(128),
  newPassword: z
    .string()
    .min(8, 'Kata sandi baru minimal 8 karakter.')
    .max(128, 'Kata sandi baru maksimal 128 karakter.'),
});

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
  const rate = checkRateLimit(
    `admin_pw:${ip}:${auth.session.user.id}`,
    10,
    LOGIN_RATE_LIMIT_WINDOW_MS
  );
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak percobaan ganti kata sandi. Tunggu beberapa menit.',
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

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data kata sandi tidak valid.',
      400,
      NO_STORE
    );
  }

  const { currentPassword, newPassword } = parsed.data;
  const passwordCheck = validateNewAdminPassword(newPassword);
  if (!passwordCheck.valid) {
    return apiError(passwordCheck.error, 400, NO_STORE);
  }
  if (newPassword === currentPassword) {
    return apiError(
      'Kata sandi baru harus berbeda dari kata sandi saat ini.',
      400,
      NO_STORE
    );
  }

  const email = auth.session.user.email;
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  if (!email || !url || !anonKey) {
    return apiError('Konfigurasi autentikasi belum lengkap.', 503, NO_STORE);
  }

  try {
    // Verifikasi kata sandi lama menggunakan client non-persisten terpisah
    const verifier = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: verifyData, error: verifyErr } =
      await verifier.auth.signInWithPassword({
        email,
        password: currentPassword,
      });

    if (
      verifyErr ||
      !verifyData.user ||
      verifyData.user.id !== auth.session.user.id
    ) {
      return apiError('Kata sandi saat ini tidak sesuai.', 400, NO_STORE);
    }

    const adminClient = createAdminSupabaseClient();
    const { error: updateErr } = await adminClient.auth.admin.updateUserById(
      auth.session.user.id,
      { password: newPassword }
    );

    if (updateErr) {
      console.error('updateUserById password error:', updateErr);
      return apiError('Gagal memperbarui kata sandi.', 500, NO_STORE);
    }

    invalidateAdminRoleCache(auth.session.user.id);
    let otherSessionsRevoked = false;
    try {
      const serverClient = await createServerSupabaseClient();
      const { error: revokeErr } = await serverClient.auth.signOut({
        scope: 'others',
      });
      otherSessionsRevoked = !revokeErr;
    } catch (revokeErr) {
      console.warn('signOut scope others warning:', revokeErr);
    }

    return apiOk({ updated: true, otherSessionsRevoked }, 200, NO_STORE);
  } catch (err) {
    console.error('POST /api/admin/accounts/password error:', err);
    return apiError('Terjadi kesalahan saat mengganti kata sandi.', 500, NO_STORE);
  }
}
