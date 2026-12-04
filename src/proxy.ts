import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { AUTH_COOKIE_OPTIONS } from '@/lib/supabase/cookieOptions';
import { getSupabaseAnonKey, getSupabaseUrl } from '@/lib/supabase/env';

export async function proxy(request: NextRequest) {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();

  if (!url || !anonKey) {
    return NextResponse.rewrite(new URL('/__404__', request.url), {
      status: 404,
    });
  }

  let response = NextResponse.next({
    request,
  });
  let authCacheHeaders: Record<string, string> = {};

  const supabase = createServerClient(url, anonKey, {
    cookieOptions: AUTH_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({
          request,
        });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        // Respons yang menulis cookie sesi tidak boleh di-cache CDN/proxy.
        authCacheHeaders = { ...authCacheHeaders, ...headers };
        for (const [key, value] of Object.entries(authCacheHeaders)) {
          response.headers.set(key, value);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const notFound = NextResponse.rewrite(new URL('/__404__', request.url), {
      status: 404,
    });
    // Teruskan perubahan cookie (rotasi atau penghapusan sesi) yang sudah
    // ditulis setAll, agar tidak hilang bersama respons 404.
    for (const cookie of response.cookies.getAll()) {
      notFound.cookies.set(cookie);
    }
    for (const [key, value] of Object.entries(authCacheHeaders)) {
      notFound.headers.set(key, value);
    }
    return notFound;
  }

  return response;
}

export const config = {
  matcher: ['/admin', '/admin/:path*'],
};
