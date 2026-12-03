import { formatDecimalToDms } from '@/lib/geo/formatCoords';

const CACHE_LIMIT = 500;
const geocodeCache = new Map<string, string>();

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

function getCacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

function setCachedAddress(key: string, address: string): void {
  if (geocodeCache.size >= CACHE_LIMIT) {
    const oldestKey = geocodeCache.keys().next().value;
    if (oldestKey) {
      geocodeCache.delete(oldestKey);
    }
  }
  geocodeCache.set(key, address);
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

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  headers?: HeadersInit
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers,
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Mengubah koordinat GPS menjadi nama lokasi/alamat yang mudah dibaca di Indonesia.
 * Menggunakan cache grid ~11m, Nominatim OpenStreetMap, fallback BigDataCloud, dan fallback derajat DMS.
 */
export async function reverseGeocodeLocation(
  latitude: number,
  longitude: number
): Promise<string> {
  const key = getCacheKey(latitude, longitude);
  const cached = geocodeCache.get(key);
  if (cached) {
    return cached;
  }

  try {
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&accept-language=id&zoom=18`;
    const res = await fetchWithTimeout(nomUrl, 2500, {
      'User-Agent': 'AbsensiLiveApp/1.0',
    });
    if (res.ok) {
      const json = (await res.json()) as NominatimResponse;
      const formatted = formatNominatimAddress(json);
      if (formatted) {
        setCachedAddress(key, formatted);
        return formatted;
      }
    }
  } catch {
    // Lanjut ke fallback kedua
  }

  try {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=id`;
    const res = await fetchWithTimeout(bdcUrl, 2000);
    if (res.ok) {
      const json = (await res.json()) as BigDataCloudResponse;
      const parts = [json.locality, json.city, json.principalSubdivision].filter(
        (part): part is string => Boolean(part && part.trim().length > 0)
      );
      const uniqueParts = Array.from(new Set(parts));
      if (uniqueParts.length > 0) {
        const formatted = uniqueParts.slice(0, 3).join(', ');
        setCachedAddress(key, formatted);
        return formatted;
      }
    }
  } catch {
    // Gunakan fallback DMS
  }

  return formatDecimalToDms(latitude, longitude);
}
