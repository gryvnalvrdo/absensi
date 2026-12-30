import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import {
  isAllowedGoogleMapsUrl,
  parseGoogleMapsCoords,
} from '@/lib/geo/geofence';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const resolveSchema = z.object({
  url: z
    .string()
    .trim()
    .min(3, 'Link atau koordinat Google Maps terlalu pendek.')
    .max(500, 'Link Google Maps maksimal 500 karakter.'),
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
  const rate = checkRateLimit(`resolve_maps:${ip}`, 30, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan konversi link Maps. Tunggu sebentar.',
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

  const parsed = resolveSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Link Google Maps tidak valid.',
      400,
      NO_STORE
    );
  }

  const rawInput = parsed.data.url;
  const looksLikeUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(rawInput) || rawInput.includes('://');
  if (looksLikeUrl && !isAllowedGoogleMapsUrl(rawInput)) {
    return apiError(
      'Link harus berupa URL HTTPS Google Maps resmi (google.com/maps atau maps.app.goo.gl).',
      400,
      NO_STORE
    );
  }

  const directCoords = parseGoogleMapsCoords(rawInput);
  if (directCoords) {
    return apiOk(
      {
        latitude: directCoords.latitude,
        longitude: directCoords.longitude,
        resolvedUrl: rawInput,
      },
      200,
      NO_STORE
    );
  }

  if (!looksLikeUrl && !isAllowedGoogleMapsUrl(rawInput)) {
    return apiError(
      'Link harus berupa URL HTTPS Google Maps resmi (google.com/maps atau maps.app.goo.gl).',
      400,
      NO_STORE
    );
  }

  let currentUrl = rawInput;
  for (let hop = 0; hop < 4; hop += 1) {
    try {
      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: { 'user-agent': 'Mozilla/5.0' },
      });

      const locationHeader = res.headers.get('location');
      if (!locationHeader) {
        break;
      }

      const nextUrl = new URL(locationHeader, currentUrl).toString();
      if (!isAllowedGoogleMapsUrl(nextUrl)) {
        break;
      }
      const parsedFromRedirect = parseGoogleMapsCoords(nextUrl);
      if (parsedFromRedirect) {
        return apiOk(
          {
            latitude: parsedFromRedirect.latitude,
            longitude: parsedFromRedirect.longitude,
            resolvedUrl: nextUrl,
          },
          200,
          NO_STORE
        );
      }

      currentUrl = nextUrl;
    } catch {
      break;
    }
  }

  return apiError(
    'Koordinat tidak ditemukan dari link tersebut. Salin link penuh Google Maps atau ketik koordinat lat, lng.',
    400,
    NO_STORE
  );
}
