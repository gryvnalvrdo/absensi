import 'server-only';

import type { User } from '@supabase/supabase-js';
import type { NextResponse } from 'next/server';
import { apiError } from '@/lib/apiResponse';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
} from '@/lib/supabase/env';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import type { ApiResponse } from '@/types/attendance';

export interface AdminSession {
  user: User;
  adminName: string;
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

export async function getAdminSessionOrNull(): Promise<AdminSession | null> {
  if (!isSupabaseConfigured() || !isSupabaseAdminConfigured()) {
    return null;
  }

  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return null;
    }

    const adminClient = createAdminSupabaseClient();
    const { data: adminRecord, error: adminError } = await adminClient
      .from('admin_users')
      .select('user_id, full_name')
      .eq('user_id', user.id)
      .maybeSingle();

    if (adminError || !adminRecord) {
      return null;
    }

    return {
      user,
      adminName:
        typeof adminRecord.full_name === 'string' && adminRecord.full_name.length > 0
          ? adminRecord.full_name
          : user.email ?? 'Admin',
    };
  } catch {
    return null;
  }
}

/**
 * Penjaga autentikasi Admin untuk seluruh API Route `/api/admin/*`.
 */
export async function requireAdmin(): Promise<RequireAdminResult> {
  const session = await getAdminSessionOrNull();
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
