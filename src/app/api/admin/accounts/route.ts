import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import {
  formatAdminAccountLoginLabel,
  getAdminUsernameDomain,
  validateAndResolveAdminIdentifier,
} from '@/lib/security/adminAccount';
import { invalidateAdminRoleCache, requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { validateNewAdminPassword } from '@/lib/security/passwordPolicy';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const createAccountSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Nama lengkap admin minimal 2 karakter.')
    .max(80, 'Nama lengkap admin maksimal 80 karakter.'),
  identifier: z
    .string()
    .trim()
    .min(3, 'Username atau email admin minimal 3 karakter.')
    .max(120, 'Username atau email admin maksimal 120 karakter.'),
  password: z
    .string()
    .min(8, 'Kata sandi minimal 8 karakter.')
    .max(128, 'Kata sandi maksimal 128 karakter.'),
});

const uuidSchema = z.string().uuid('ID akun admin tidak valid.');

export interface AdminAccountSummary {
  userId: string;
  fullName: string;
  email: string;
  username: string | null;
  createdAt: string;
  isCurrentUser: boolean;
}

const ACCOUNT_USERS_PER_PAGE = 200;
const ACCOUNT_USERS_MAX_PAGES = 20;

async function listAllAuthUserEmails(
  adminClient: ReturnType<typeof createAdminSupabaseClient>
): Promise<{ emailMap: Map<string, string>; error: Error | null }> {
  const emailMap = new Map<string, string>();
  for (let page = 1; page <= ACCOUNT_USERS_MAX_PAGES; page += 1) {
    const authRes = await adminClient.auth.admin.listUsers({
      page,
      perPage: ACCOUNT_USERS_PER_PAGE,
    });
    if (authRes.error) {
      return { emailMap, error: new Error(authRes.error.message) };
    }
    const batch = authRes.data?.users ?? [];
    for (const user of batch) {
      emailMap.set(user.id, user.email ?? '');
    }
    if (batch.length < ACCOUNT_USERS_PER_PAGE) {
      break;
    }
  }
  return { emailMap, error: null };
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
    const [{ data: adminRows, error: adminErr }, authUsersRes] =
      await Promise.all([
        adminClient
          .from('admin_users')
          .select('user_id, full_name, created_at')
          .order('created_at', { ascending: true }),
        listAllAuthUserEmails(adminClient),
      ]);

    if (adminErr || authUsersRes.error) {
      if (authUsersRes.error) {
        console.error('auth.admin.listUsers error:', authUsersRes.error);
      }
      return apiError('Gagal memuat daftar akun admin.', 500, NO_STORE);
    }

    const emailMap = authUsersRes.emailMap;
    const domain = getAdminUsernameDomain();

    const accounts: AdminAccountSummary[] = (adminRows ?? []).map((row) => {
      const userId = row.user_id as string;
      const rawEmail = emailMap.get(userId) ?? '';
      const formatted = rawEmail
        ? formatAdminAccountLoginLabel(rawEmail, domain)
        : { email: '', username: null };
      return {
        userId,
        fullName: (row.full_name as string) || 'Admin',
        email: formatted.email,
        username: formatted.username,
        createdAt: row.created_at as string,
        isCurrentUser: userId === auth.session.user.id,
      };
    });

    return apiOk({ accounts, usernameDomain: domain }, 200, NO_STORE);
  } catch (err) {
    console.error('GET /api/admin/accounts error:', err);
    return apiError('Gagal memuat daftar akun admin.', 500, NO_STORE);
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
  const rate = checkRateLimit(`admin_accounts:${ip}`, 20, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan pengelolaan akun admin. Tunggu sebentar lalu coba lagi.',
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

  const parsed = createAccountSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data akun admin tidak valid.',
      400,
      NO_STORE
    );
  }

  const domain = getAdminUsernameDomain();
  const resolved = validateAndResolveAdminIdentifier(
    parsed.data.identifier,
    domain
  );
  if (!resolved.valid) {
    return apiError(resolved.error, 400, NO_STORE);
  }

  const passwordCheck = validateNewAdminPassword(parsed.data.password);
  if (!passwordCheck.valid) {
    return apiError(passwordCheck.error, 400, NO_STORE);
  }

  const adminClient = createAdminSupabaseClient();

  try {
    const { data: created, error: createErr } =
      await adminClient.auth.admin.createUser({
        email: resolved.email,
        password: parsed.data.password,
        email_confirm: true,
        user_metadata: {
          full_name: parsed.data.fullName,
        },
      });

    if (createErr || !created.user) {
      const msg = (createErr?.message ?? '').toLowerCase();
      if (
        msg.includes('already') ||
        msg.includes('exists') ||
        msg.includes('registered')
      ) {
        return apiError(
          'Username atau email sudah digunakan akun lain.',
          409,
          NO_STORE
        );
      }
      console.error('auth.admin.createUser error:', createErr);
      return apiError('Gagal membuat akun admin baru.', 500, NO_STORE);
    }

    const { data: insertedRow, error: insertErr } = await adminClient
      .from('admin_users')
      .insert({
        user_id: created.user.id,
        full_name: parsed.data.fullName,
      })
      .select('user_id, full_name, created_at')
      .single();

    if (insertErr || !insertedRow) {
      await adminClient.auth.admin.deleteUser(created.user.id).catch(() => {});
      console.error('Insert admin_users error:', insertErr);
      return apiError('Gagal menyimpan profil akun admin.', 500, NO_STORE);
    }

    const formatted = formatAdminAccountLoginLabel(
      created.user.email ?? resolved.email,
      domain
    );
    const account: AdminAccountSummary = {
      userId: insertedRow.user_id as string,
      fullName: insertedRow.full_name as string,
      email: formatted.email,
      username: formatted.username ?? resolved.username,
      createdAt: insertedRow.created_at as string,
      isCurrentUser: false,
    };

    invalidateAdminRoleCache();
    return apiOk({ account }, 201, NO_STORE);
  } catch (err) {
    console.error('POST /api/admin/accounts error:', err);
    return apiError('Gagal membuat akun admin baru.', 500, NO_STORE);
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
  const rate = checkRateLimit(`admin_accounts:${ip}`, 20, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan pengelolaan akun admin. Tunggu sebentar lalu coba lagi.',
      429,
      { ...NO_STORE, 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  const { searchParams } = new URL(request.url);
  const userId = searchParams.get('userId')?.trim() ?? '';
  const uuidCheck = uuidSchema.safeParse(userId);
  if (!uuidCheck.success) {
    return apiError('ID akun admin tidak valid.', 400, NO_STORE);
  }

  if (userId === auth.session.user.id) {
    return apiError(
      'Tidak dapat menghapus akun yang sedang Anda gunakan.',
      400,
      NO_STORE
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const { data: allAdmins, error: listErr } = await adminClient
      .from('admin_users')
      .select('user_id');

    if (listErr) {
      return apiError('Gagal memeriksa daftar akun admin.', 500, NO_STORE);
    }

    const adminIds = (allAdmins ?? []).map((r) => r.user_id as string);
    if (!adminIds.includes(userId)) {
      return apiError('Akun admin tidak ditemukan.', 404, NO_STORE);
    }
    if (adminIds.length <= 1) {
      return apiError('Minimal harus ada 1 akun Admin aktif.', 400, NO_STORE);
    }

    const { error: delProfileErr } = await adminClient
      .from('admin_users')
      .delete()
      .eq('user_id', userId);

    if (delProfileErr) {
      return apiError('Gagal menghapus data akun admin.', 500, NO_STORE);
    }

    const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(
      userId
    );
    if (delAuthErr) {
      console.error('auth.admin.deleteUser warning:', delAuthErr);
    }

    invalidateAdminRoleCache(userId);
    return apiOk({ deletedUserId: userId }, 200, NO_STORE);
  } catch (err) {
    console.error('DELETE /api/admin/accounts error:', err);
    return apiError('Gagal menghapus akun admin.', 500, NO_STORE);
  }
}
