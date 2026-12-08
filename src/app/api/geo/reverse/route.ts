import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import {
  formatDecimalCoords,
  formatDecimalToDms,
  isValidCoordinate,
} from '@/lib/geo/formatCoords';
import { reverseGeocodeLocation } from '@/lib/geo/reverseGeocode';
import { getAdminSessionOrNull } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const querySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

export async function GET(request: Request) {
  const secFetchSite = request.headers
    .get('sec-fetch-site')
    ?.trim()
    .toLowerCase();
  const hasReferer = Boolean(request.headers.get('referer')?.trim());
  const isBrowserSameOrigin =
    secFetchSite === 'same-origin' && hasReferer && isSameOriginRequest(request);

  if (!isBrowserSameOrigin) {
    const adminSession = await getAdminSessionOrNull();
    if (!adminSession) {
      return apiError(
        'Permintaan tidak berasal dari domain aplikasi yang sah.',
        403,
        NO_STORE
      );
    }
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`geo:${ip}`, 30, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError('Terlalu banyak permintaan lokasi.', 429, {
      ...NO_STORE,
      'Retry-After': String(rate.retryAfterSeconds),
    });
  }

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    lat: searchParams.get('lat'),
    lng: searchParams.get('lng'),
  });

  if (!parsed.success || !isValidCoordinate(parsed.data.lat, parsed.data.lng)) {
    return apiError('Koordinat GPS tidak valid.', 400, NO_STORE);
  }

  const { lat, lng } = parsed.data;
  const address = await reverseGeocodeLocation(lat, lng, {
    cacheNamespace: `public:${ip}`,
  });

  return apiOk(
    {
      address,
      dms: formatDecimalToDms(lat, lng),
      decimal: formatDecimalCoords(lat, lng),
    },
    200,
    NO_STORE
  );
}
