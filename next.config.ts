import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';

function resolveSupabaseCspSources(): { img: string; connect: string } {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:') {
        return {
          img: `https://${parsed.host}`,
          connect: `https://${parsed.host} wss://${parsed.host}`,
        };
      }
      if (parsed.protocol === 'http:') {
        return {
          img: `http://${parsed.host}`,
          connect: `http://${parsed.host} ws://${parsed.host}`,
        };
      }
    } catch {
      // Gunakan fallback host Supabase standar jika URL env tidak valid.
    }
  }
  return {
    img: 'https://*.supabase.co',
    connect: 'https://*.supabase.co wss://*.supabase.co',
  };
}

const supabaseCsp = resolveSupabaseCspSources();

// Next.js 16 `cacheComponents: true` melayani shell statis/PPR tanpa nonce per-request,
// sehingga CSP memakai header statis (tetap tanpa `'unsafe-eval'` pada build produksi).
const cspValue = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabaseCsp.img}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseCsp.connect}`,
  "media-src 'self' blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['web-push'],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), geolocation=(self), microphone=()',
          },
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          },
          {
            key: 'Content-Security-Policy',
            value: cspValue,
          },
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin',
          },
        ],
      },
      {
        source: '/admin/:path*',
        headers: [
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow',
          },
        ],
      },
      {
        source: '/hrgaho-panel-84k2',
        headers: [
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow',
          },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-cache, no-store, must-revalidate',
          },
          {
            key: 'Service-Worker-Allowed',
            value: '/',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
