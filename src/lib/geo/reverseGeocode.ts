import { formatDecimalToDms } from '@/lib/geo/formatCoords';

const CACHE_LIMIT = 500;
const FAILURE_TTL_MS = 5 * 60_000;
const geocodeCache = new Map<string, string>();
// Sel yang baru saja gagal di-geocode; mencegah panggilan ulang ke penyedia
// untuk setiap baris/permintaan selama penyedia sedang menolak.
const failureCache = new Map<string, number>();
// Pencarian yang sedang berjalan per kunci, agar baris-baris pada sel yang sama
// berbagi satu panggilan ke penyedia.
const inFlight = new Map<string, Promise<string | null>>();

interface NominatimAddress {
  road?: string;
  pedestrian?: string;
  residential?: string;
  neighbourhood?: string;
  suburb?: string;
  village?: string;
  town?: string;
  city_district?: string;
  city?: string;
  county?: string;
  state?: string;
}

interface NominatimResponse {
  display_name?: string;
  address?: NominatimAddress;
}

interface BigDataCloudResponse {
  locality?: string;
  city?: string;
  principalSubdivision?: string;
}

function getCellKey(lat: number, lng: number): string {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

function setBounded<V>(map: Map<string, V>, key: string, value: V): void {
  if (!map.has(key) && map.size >= CACHE_LIMIT) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

function formatNominatimAddress(data: NominatimResponse): string | null {
  const addr = data.address;
  if (addr) {
    const street = addr.road ?? addr.pedestrian ?? addr.residential;
    const area =
      addr.village ?? addr.suburb ?? addr.neighbourhood ?? addr.city_district;
    const city = addr.city ?? addr.town ?? addr.county;
    const province = addr.state;

    const parts = [street, area, city, province].filter(
      (part): part is string => Boolean(part && part.trim().length > 0)
    );
    const uniqueParts = Array.from(new Set(parts));
    if (uniqueParts.length > 0) {
      return uniqueParts.slice(0, 3).join(', ');
    }
  }

  if (typeof data.display_name === 'string' && data.display_name.trim()) {
    return data.display_name
      .split(',')
      .slice(0, 3)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');
  }

  return null;
}

// Batas waktu mencakup pembacaan body, bukan hanya header, agar penyedia
// yang lambat mengirim body tidak menahan request tanpa batas.
async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs: number,
  headers?: HeadersInit
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export interface ReverseGeocodeOptions {
  /**
   * Ruang nama cache. Pencarian publik harus memakai namespace per pemanggil
   * agar hit/miss cache tidak membocorkan lokasi yang dicari pihak lain.
   */
  cacheNamespace?: string;
}

/**
 * Mengubah koordinat GPS menjadi nama lokasi/alamat yang mudah dibaca di Indonesia.
 * Menggunakan cache grid ~11m, Nominatim OpenStreetMap, fallback BigDataCloud, dan fallback derajat DMS.
 */
export async function reverseGeocodeLocation(
  latitude: number,
  longitude: number,
  options: ReverseGeocodeOptions = {}
): Promise<string> {
  const cell = getCellKey(latitude, longitude);
  const key = `${options.cacheNamespace ?? 'internal'}|${cell}`;
  const cached = geocodeCache.get(key);
  if (cached) {
    return cached;
  }

  const fallback = formatDecimalToDms(latitude, longitude);
  const failedAt = failureCache.get(key);
  if (failedAt !== undefined && Date.now() - failedAt < FAILURE_TTL_MS) {
    return fallback;
  }

  let lookup = inFlight.get(key);
  if (!lookup) {
    lookup = lookupProviders(cell, key).finally(() => {
      inFlight.delete(key);
    });
    inFlight.set(key, lookup);
  }
  return (await lookup) ?? fallback;
}

async function lookupProviders(
  cell: string,
  key: string
): Promise<string | null> {
  // Penyedia pihak ketiga hanya menerima koordinat sel 4 desimal (±11 m),
  // presisi yang sama dengan kunci cache.
  const [latCell, lngCell] = cell.split(',');

  try {
    const appOrigin =
      process.env.NEXT_PUBLIC_APP_URL?.trim() ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : 'https://absensi-gmm.vercel.app');
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latCell}&lon=${lngCell}&accept-language=id&zoom=18`;
    const json = await fetchJsonWithTimeout<NominatimResponse>(nomUrl, 2500, {
      'User-Agent': `AbsensiGMM/1.0 (${appOrigin})`,
    });
    const formatted = json ? formatNominatimAddress(json) : null;
    if (formatted) {
      setBounded(geocodeCache, key, formatted);
      failureCache.delete(key);
      return formatted;
    }
  } catch {
    // Lanjut ke fallback kedua
  }

  try {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latCell}&longitude=${lngCell}&localityLanguage=id`;
    const json = await fetchJsonWithTimeout<BigDataCloudResponse>(bdcUrl, 2000);
    if (json) {
      const parts = [json.locality, json.city, json.principalSubdivision].filter(
        (part): part is string => Boolean(part && part.trim().length > 0)
      );
      const uniqueParts = Array.from(new Set(parts));
      if (uniqueParts.length > 0) {
        const formatted = uniqueParts.slice(0, 3).join(', ');
        setBounded(geocodeCache, key, formatted);
        failureCache.delete(key);
        return formatted;
      }
    }
  } catch {
    // Gunakan fallback DMS
  }

  setBounded(failureCache, key, Date.now());
  return null;
}
