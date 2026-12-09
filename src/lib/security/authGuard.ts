import 'server-only';

import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { apiError } from '@/lib/apiResponse';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAuthCookieName } from '@/lib/supabase/cookieOptions';
import {
  getSupabaseAnonKey,
  getSupabaseUrl,
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
} from '@/lib/supabase/env';
import { getCachedSupabaseJwks } from '@/lib/supabase/jwksCache';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import type { ApiResponse } from '@/types/attendance';

export interface AdminSessionUser {
  id: string;
  email: string | null;
}

export interface AdminSession {
  user: AdminSessionUser;
  adminName: string;
}

export interface AdminAuthOptions {
  strict?: boolean;
}

export type RequireAdminResult =
  | {
      authorized: true;
      session: AdminSession;
    }
  | {
      authorized: false;
      response: NextResponse<ApiResponse<never>>;
    };

const ADMIN_ROLE_CACHE_TTL_MS = 30_000;
const adminRoleCache = new Map<
  string,
  { adminName: string; expiresAt: number }
>();

export function invalidateAdminRoleCache(userId?: string): void {
  if (userId) {
    adminRoleCache.delete(userId);
    return;
  }
  adminRoleCache.clear();
}

export function primeAdminRoleCache(userId: string, adminName: string): void {
  adminRoleCache.set(userId, {
    adminName,
    expiresAt: Date.now() + ADMIN_ROLE_CACHE_TTL_MS,
  });
}

export async function getAdminSessionOrNull(
  options?: AdminAuthOptions
): Promise<AdminSession | null> {
  if (!isSupabaseConfigured() || !isSupabaseAdminConfigured()) {
    return null;
  }

  try {
    const cookieStore = await cookies();
    const hasAuthCookie = cookieStore
      .getAll()
      .some((c) => isSupabaseAuthCookieName(c.name));
    if (!hasAuthCookie) {
      return null;
    }

    const supabase = await createServerSupabaseClient();
    const strict = options?.strict ?? false;

    let userId: string | undefined;
    let email: string | null = null;

    if (strict) {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError || !user) {
        return null;
      }
      userId = user.id;
      email = user.email ?? null;
    } else {
      const url = getSupabaseUrl();
      const anonKey = getSupabaseAnonKey();
      const jwks =
        url && anonKey ? await getCachedSupabaseJwks(url, anonKey) : undefined;
      const { data: claimsData, error: claimsError } =
        await supabase.auth.getClaims(undefined, jwks ? { jwks } : undefined);
      const claims = claimsData?.claims;
      if (claimsError || !claims?.sub) {
        return null;
      }
      userId = claims.sub;
      email = typeof claims.email === 'string' ? claims.email : null;
    }

    if (!strict) {
      const cached = adminRoleCache.get(userId);
      if (cached && cached.expiresAt > Date.now()) {
        return {
          user: { id: userId, email },
          adminName: cached.adminName,
        };
      }
    }

    const adminClient = createAdminSupabaseClient();
    const { data: adminRecord, error: adminError } = await adminClient
      .from('admin_users')
      .select('user_id, full_name')
      .eq('user_id', userId)
      .maybeSingle();

    if (adminError || !adminRecord) {
      adminRoleCache.delete(userId);
      return null;
    }

    const adminName =
      typeof adminRecord.full_name === 'string' &&
      adminRecord.full_name.length > 0
        ? adminRecord.full_name
        : email ?? 'Admin';

    primeAdminRoleCache(userId, adminName);

    return {
      user: { id: userId, email },
      adminName,
    };
  } catch {
    return null;
  }
}

/**
 * Penjaga autentikasi Admin untuk seluruh API Route `/api/admin/*`.
 */
export async function requireAdmin(
  options?: AdminAuthOptions
): Promise<RequireAdminResult> {
  const session = await getAdminSessionOrNull(options);
  if (!session) {
    return {
      authorized: false,
      response: apiError(
        'Akses ditolak. Silakan login sebagai Admin terlebih dahulu.',
        401
      ),
    };
  }

  return {
    authorized: true,
    session,
  };
}
