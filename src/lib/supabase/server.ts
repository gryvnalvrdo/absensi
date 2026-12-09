import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import {
  AUTH_COOKIE_OPTIONS,
  isSupabaseAuthCookieName,
} from '@/lib/supabase/cookieOptions';
import { getSupabaseAnonKey, getSupabaseUrl } from '@/lib/supabase/env';
import { resilientSupabaseFetch } from '@/lib/supabase/resilientFetch';

export async function createServerSupabaseClient(): Promise<SupabaseClient> {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();

  if (!url || !anonKey) {
    throw new Error(
      'Konfigurasi Supabase server belum diatur (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).'
    );
  }

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookieOptions: AUTH_COOKIE_OPTIONS,
    global: {
      fetch: resilientSupabaseFetch,
    },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Diabaikan saat dipanggil dari Server Component read-only (refresh ditangani proxy.ts)
        }
      },
    },
  });
}

/**
 * Menghapus cookie sesi Supabase dari respons saat ini. Dipakai bila signOut()
 * gagal menghubungi server Auth, karena dalam kondisi itu auth-js tidak
 * menghapus sesi lokal sehingga cookie admin tetap tertinggal di browser.
 */
export async function clearSupabaseAuthCookies(): Promise<void> {
  const cookieStore = await cookies();
  for (const { name } of cookieStore.getAll()) {
    if (isSupabaseAuthCookieName(name)) {
      cookieStore.delete({ name, path: AUTH_COOKIE_OPTIONS.path ?? '/' });
    }
  }
}
