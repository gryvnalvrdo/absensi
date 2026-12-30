import type {
  OfficeLocation,
  PublicGeofencePolicy,
} from '@/lib/attendance/policyConfig';

export interface GeofenceEvaluationResult {
  allowed: boolean;
  exempt: boolean;
  matchedOffice: OfficeLocation | null;
  nearestOffice: OfficeLocation | null;
  distanceMeters: number | null;
  reason: string | null;
}

const EARTH_RADIUS_METERS = 6_371_000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const a =
    sinLat * sinLat +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

export function parseGoogleMapsCoords(
  input: string
): { latitude: number; longitude: number } | null {
  const text = input.trim();
  if (!text) return null;

  // Format: !3dlat!4dlng (pin akurat Google Maps), ?q=lat,lng, @lat,lng, atau "lat, lng"
  const patterns = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i,
    /@(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
    /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/,
  ];

  for (const regex of patterns) {
    const match = text.match(regex);
    if (!match) continue;
    const latitude = Number.parseFloat(match[1]!);
    const longitude = Number.parseFloat(match[2]!);
    if (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitude >= -180 &&
      longitude <= 180
    ) {
      return { latitude, longitude };
    }
  }

  return null;
}

export function findNearestOffice(
  latitude: number,
  longitude: number,
  offices: OfficeLocation[]
): { office: OfficeLocation; distanceMeters: number } | null {
  const enabledOffices = offices.filter((o) => o.enabled);
  if (enabledOffices.length === 0) return null;

  let best: { office: OfficeLocation; distanceMeters: number } | null = null;
  for (const office of enabledOffices) {
    const distanceMeters = calculateDistanceMeters(
      latitude,
      longitude,
      office.latitude,
      office.longitude
    );
    if (!best || distanceMeters < best.distanceMeters) {
      best = { office, distanceMeters };
    }
  }
  return best;
}

export function evaluateGeofence(params: {
  latitude: number;
  longitude: number;
  gpsAccuracy?: number | null;
  policy: PublicGeofencePolicy;
  isExempt?: boolean;
}): GeofenceEvaluationResult {
  const { latitude, longitude, gpsAccuracy, policy, isExempt = false } = params;
  const enabledOffices = policy.officeLocations.filter((o) => o.enabled);
  const nearest = findNearestOffice(latitude, longitude, enabledOffices);

  if (isExempt) {
    const matched =
      nearest && nearest.distanceMeters <= nearest.office.radiusMeters
        ? nearest.office
        : null;
    return {
      allowed: true,
      exempt: true,
      matchedOffice: matched,
      nearestOffice: nearest?.office ?? null,
      distanceMeters: nearest?.distanceMeters ?? null,
      reason: null,
    };
  }

  if (!policy.enforceGeofence || enabledOffices.length === 0) {
    return {
      allowed: true,
      exempt: false,
      matchedOffice: nearest?.office ?? null,
      nearestOffice: nearest?.office ?? null,
      distanceMeters: nearest?.distanceMeters ?? null,
      reason: null,
    };
  }

  if (policy.enforceGeofence && policy.maxGpsAccuracyMeters > 0) {
    if (
      gpsAccuracy === null ||
      gpsAccuracy === undefined ||
      !Number.isFinite(gpsAccuracy) ||
      gpsAccuracy <= 0
    ) {
      return {
        allowed: false,
        exempt: false,
        matchedOffice: null,
        nearestOffice: nearest?.office ?? null,
        distanceMeters: nearest?.distanceMeters ?? null,
        reason:
          'Akurasi sinyal GPS tidak terbaca. Aktifkan Lokasi Akurat lalu perbarui lokasi.',
      };
    }

    if (gpsAccuracy > policy.maxGpsAccuracyMeters) {
      return {
        allowed: false,
        exempt: false,
        matchedOffice: null,
        nearestOffice: nearest?.office ?? null,
        distanceMeters: nearest?.distanceMeters ?? null,
        reason: `Sinyal GPS terlalu lemah (±${Math.round(gpsAccuracy)} m, maksimal ±${policy.maxGpsAccuracyMeters} m). Pindah ke area terbuka atau aktifkan Lokasi Akurat lalu perbarui GPS.`,
      };
    }
  }

  let matchedBest: { office: OfficeLocation; distanceMeters: number } | null =
    null;
  for (const office of enabledOffices) {
    const distanceMeters = calculateDistanceMeters(
      latitude,
      longitude,
      office.latitude,
      office.longitude
    );
    if (
      distanceMeters <= office.radiusMeters &&
      (!matchedBest || distanceMeters < matchedBest.distanceMeters)
    ) {
      matchedBest = { office, distanceMeters };
    }
  }

  if (matchedBest) {
    return {
      allowed: true,
      exempt: false,
      matchedOffice: matchedBest.office,
      nearestOffice: matchedBest.office,
      distanceMeters: matchedBest.distanceMeters,
      reason: null,
    };
  }

  const refOffice = nearest?.office ?? enabledOffices[0]!;
  const dist = nearest?.distanceMeters ?? 0;
  const distLabel =
    dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${dist} m`;

  return {
    allowed: false,
    exempt: false,
    matchedOffice: null,
    nearestOffice: refOffice,
    distanceMeters: dist,
    reason: `Anda berada di luar area kantor (${distLabel} dari ${refOffice.name}, batas ${refOffice.radiusMeters} m). Pastikan Anda sudah di lokasi kantor.`,
  };
}

export interface ResolvedLogOffice {
  officeId: string;
  officeName: string;
  distanceMeters: number;
}

const ALLOWED_GOOGLE_MAPS_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'maps.google.com',
  'www.google.com',
  'google.com',
]);

export function isAllowedGoogleMapsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username !== '' || parsed.password !== '') return false;
    if (parsed.port) return false;
    return ALLOWED_GOOGLE_MAPS_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function resolveOfficeForLog(
  log: {
    check_in_latitude?: number | null;
    check_in_longitude?: number | null;
    check_out_latitude?: number | null;
    check_out_longitude?: number | null;
  } | null,
  offices: OfficeLocation[]
): ResolvedLogOffice | null {
  if (!log || offices.length === 0) return null;

  const lat =
    log.check_in_latitude !== null &&
    log.check_in_latitude !== undefined &&
    log.check_in_longitude !== null &&
    log.check_in_longitude !== undefined
      ? log.check_in_latitude
      : log.check_out_latitude ?? null;
  const lng =
    log.check_in_latitude !== null &&
    log.check_in_latitude !== undefined &&
    log.check_in_longitude !== null &&
    log.check_in_longitude !== undefined
      ? log.check_in_longitude
      : log.check_out_longitude ?? null;

  if (lat === null || lng === null || (lat === 0 && lng === 0)) {
    return null;
  }

  const enabled = offices.filter((o) => o.enabled);
  const pool = enabled.length > 0 ? enabled : offices;

  let best: { office: OfficeLocation; distanceMeters: number } | null = null;
  for (const office of pool) {
    const distanceMeters = calculateDistanceMeters(
      lat,
      lng,
      office.latitude,
      office.longitude
    );
    if (!best || distanceMeters < best.distanceMeters) {
      best = { office, distanceMeters };
    }
  }

  if (!best) return null;
  const maxMatchDistance = Math.max(best.office.radiusMeters * 3, 500);
  if (best.distanceMeters > maxMatchDistance) {
    return null;
  }

  return {
    officeId: best.office.id,
    officeName: best.office.name,
    distanceMeters: best.distanceMeters,
  };
}
