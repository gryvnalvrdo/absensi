import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  loadAttendancePolicy,
  toPublicGeofencePolicy,
} from '@/lib/attendance/policyStore';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import { resolveIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { isValidCoordinate } from '@/lib/geo/formatCoords';
import { evaluateGeofence } from '@/lib/geo/geofence';
import {
  attachDeviceCookie,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import {
  hashCookieForProof,
  LOCATION_TOKEN_TTL_MS,
  signLocationToken,
} from '@/lib/security/signedProofs';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { LocationVerificationResult } from '@/types/attendance';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const verifyLocationSchema = z.object({
  latitude: z.coerce
    .number({ error: 'Koordinat GPS tidak valid.' })
    .min(-90)
    .max(90),
  longitude: z.coerce
    .number({ error: 'Koordinat GPS tidak valid.' })
    .min(-180)
    .max(180),
  gpsAccuracy: z.coerce.number().min(0).max(50_000).optional(),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503,
      NO_STORE
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`verify_loc:${ip}`, 40, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan pengecekan lokasi. Tunggu sebentar lalu coba lagi.',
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

  const parsed = verifyLocationSchema.safeParse(body);
  if (
    !parsed.success ||
    !isValidCoordinate(parsed.data.latitude, parsed.data.longitude)
  ) {
    return apiError('Koordinat GPS tidak valid atau belum terdeteksi.', 400, NO_STORE);
  }

  try {
    const [settings, policy] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
    ]);

    const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);
    const exemptIds = policy.geofenceExemptEmployeeIds;

    const geoEval = evaluateGeofence({
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      gpsAccuracy: parsed.data.gpsAccuracy,
      policy: toPublicGeofencePolicy(policy),
      isExempt: false,
    });

    const timezone = resolveIndonesianTimezone({
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      fallbackTimezone: settings.timezone,
    });

    const expiresAtMs = Date.now() + LOCATION_TOKEN_TTL_MS;
    const locationToken = geoEval.allowed
      ? signLocationToken({
          lat: parsed.data.latitude,
          lng: parsed.data.longitude,
          acc: parsed.data.gpsAccuracy ?? 0,
          officeId: geoEval.matchedOffice?.id ?? null,
          officeName: geoEval.matchedOffice?.name ?? null,
          cookieHash: hashCookieForProof(cookieId),
          exp: expiresAtMs,
        })
      : null;

    let hasExemptLookup = false;
    if (!geoEval.allowed && exemptIds.length > 0) {
      const adminClient = createAdminSupabaseClient();
      const { count } = await adminClient
        .from('employees')
        .select('id', { count: 'exact', head: true })
        .eq('is_active', true)
        .in('id', exemptIds);
      hasExemptLookup = (count ?? 0) > 0;
    }

    const payload: LocationVerificationResult = {
      allowed: geoEval.allowed,
      exempt: false,
      hasExemptLookup,
      officeName: geoEval.matchedOffice?.name ?? null,
      nearestOfficeName: geoEval.nearestOffice?.name ?? null,
      distanceMeters: geoEval.distanceMeters,
      radiusMeters:
        (geoEval.matchedOffice ?? geoEval.nearestOffice)?.radiusMeters ?? null,
      reason: geoEval.reason,
      timezone,
      locationToken,
      expiresAt: locationToken ? new Date(expiresAtMs).toISOString() : null,
      unclaimedCount: null,
    };

    const res = apiOk(payload, 200, NO_STORE);
    return isNew ? attachDeviceCookie(res, cookieId) : res;
  } catch (err) {
    console.error('POST /api/attendance/verify-location error:', err);
    return apiError('Gagal memverifikasi lokasi kantor.', 500, NO_STORE);
  }
}
