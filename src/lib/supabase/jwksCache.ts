import type { SupabaseClient } from '@supabase/supabase-js';
import { resilientSupabaseFetch } from '@/lib/supabase/resilientFetch';

type CachedJwks = NonNullable<
  NonNullable<Parameters<SupabaseClient['auth']['getClaims']>[1]>['jwks']
>;

const JWKS_CACHE_TTL_MS = 10 * 60_000;

let cachedEntry: { jwks: CachedJwks; expiresAt: number } | null = null;
let inFlightPromise: Promise<CachedJwks | undefined> | null = null;

/**
 * Mengambil dan menyimpan JWKS publik Supabase di memori proses (10 menit)
 * agar `supabase.auth.getClaims()` dapat memverifikasi JWT ES256 secara lokal
 * dalam <1ms tanpa perjalanan jaringan ke Auth server pada setiap request.
 */
export async function getCachedSupabaseJwks(
  supabaseUrl: string,
  anonKey: string
): Promise<CachedJwks | undefined> {
  const now = Date.now();
  if (cachedEntry && cachedEntry.expiresAt > now) {
    return cachedEntry.jwks;
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  const baseUrl = supabaseUrl.replace(/\/+$/, '');
  inFlightPromise = (async () => {
    try {
      const res = await resilientSupabaseFetch(
        `${baseUrl}/auth/v1/.well-known/jwks.json`,
        {
          headers: { apikey: anonKey },
          cache: 'no-store',
        }
      );
      if (!res.ok) {
        return cachedEntry?.jwks;
      }
      const json = (await res.json()) as { keys?: CachedJwks['keys'] };
      if (Array.isArray(json.keys) && json.keys.length > 0) {
        const jwks: CachedJwks = { keys: json.keys };
        cachedEntry = {
          jwks,
          expiresAt: Date.now() + JWKS_CACHE_TTL_MS,
        };
        return jwks;
      }
    } catch {
      // Gunakan JWKS cache lama jika jaringan gagal sesaat
    }
    return cachedEntry?.jwks;
  })().finally(() => {
    inFlightPromise = null;
  });

  return inFlightPromise;
}
