export type IndonesianTimezone =
  | 'Asia/Jakarta'
  | 'Asia/Makassar'
  | 'Asia/Jayapura';

/**
 * Menormalkan nama zona waktu IANA (termasuk alias seperti Asia/Pontianak)
 * menjadi salah satu dari 3 zona waktu resmi Indonesia (WIB, WITA, WIT).
 */
export function normalizeIndonesianTimezone(
  rawTz: string | null | undefined
): IndonesianTimezone | null {
  if (!rawTz) return null;
  const normalized = rawTz.trim();

  switch (normalized) {
    case 'Asia/Jakarta':
    case 'Asia/Pontianak':
    case 'WIB':
      return 'Asia/Jakarta';
    case 'Asia/Makassar':
    case 'Asia/Ujung_Pandang':
    case 'WITA':
      return 'Asia/Makassar';
    case 'Asia/Jayapura':
    case 'WIT':
      return 'Asia/Jayapura';
    default:
      return null;
  }
}

/**
 * Menentukan zona waktu WIB / WITA / WIT berdasarkan koordinat GPS di wilayah Indonesia.
 */
export function inferIndonesianTimezoneFromCoords(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): IndonesianTimezone | null {
  if (
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return null;
  }

  // Rentang geografis wilayah Indonesia
  if (latitude < -12 || latitude > 7 || longitude < 94 || longitude > 142) {
    return null;
  }

  if (longitude < 114.2) {
    return 'Asia/Jakarta';
  }
  if (longitude < 125.5) {
    return 'Asia/Makassar';
  }
  return 'Asia/Jayapura';
}

export function resolveIndonesianTimezone(options: {
  latitude?: number | null;
  longitude?: number | null;
  clientTimezone?: string | null;
  fallbackTimezone?: string | null;
}): IndonesianTimezone {
  const fromCoords = inferIndonesianTimezoneFromCoords(
    options.latitude,
    options.longitude
  );
  if (fromCoords) {
    return fromCoords;
  }

  const fromClient = normalizeIndonesianTimezone(options.clientTimezone);
  if (fromClient) {
    return fromClient;
  }

  const fromFallback = normalizeIndonesianTimezone(options.fallbackTimezone);
  return fromFallback ?? 'Asia/Makassar';
}

export function detectBrowserIndonesianTimezone(
  fallback: string = 'Asia/Makassar'
): IndonesianTimezone {
  if (typeof Intl !== 'undefined') {
    try {
      const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const matched = normalizeIndonesianTimezone(browserTz);
      if (matched) {
        return matched;
      }
    } catch {
      // Gunakan fallback bila browser gagal membaca zona waktu
    }
  }
  return normalizeIndonesianTimezone(fallback) ?? 'Asia/Makassar';
}
