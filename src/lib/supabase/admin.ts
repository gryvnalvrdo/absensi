import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseServiceRoleKey, getSupabaseUrl } from '@/lib/supabase/env';
import { resilientSupabaseFetch } from '@/lib/supabase/resilientFetch';

let adminClient: SupabaseClient | null = null;

/**
 * Klien Supabase dengan hak akses Service Role.
 * HANYA boleh digunakan di sisi server (API Route / Server Component).
 */
export function createAdminSupabaseClient(): SupabaseClient {
  if (adminClient) {
    return adminClient;
  }

  const url = getSupabaseUrl();
  const serviceRoleKey = getSupabaseServiceRoleKey();

  if (!url || !serviceRoleKey) {
    throw new Error(
      'Konfigurasi Supabase Admin belum diatur (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).'
    );
  }

  adminClient = createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      fetch: resilientSupabaseFetch,
    },
  });

  return adminClient;
}
