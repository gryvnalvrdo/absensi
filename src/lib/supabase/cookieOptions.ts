import type { CookieOptionsWithName } from '@supabase/ssr';

/**
 * Opsi cookie sesi admin Supabase. Semua akses data admin lewat route handler,
 * dan client browser hanya dipakai untuk channel broadcast publik tanpa sesi,
 * sehingga token tidak perlu terbaca JavaScript (HttpOnly). Secure di produksi.
 */
export const AUTH_COOKIE_OPTIONS: CookieOptionsWithName = {
  path: '/',
  sameSite: 'lax',
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
};

export function isSupabaseAuthCookieName(name: string): boolean {
  return name.startsWith('sb-') && name.includes('-auth-token');
}
