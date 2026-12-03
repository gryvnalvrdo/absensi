export interface ParsedStoredDeviceToken {
  clientToken: string | null;
  cookieToken: string | null;
}

export function normalizeClientDeviceHash(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const clean = raw.trim().toLowerCase();
  if (clean.length < 12 || clean.length > 128) return null;
  if (!/^[a-z0-9_-]+$/.test(clean)) return null;
  return clean;
}

export function parseStoredDeviceToken(
  stored: string | null | undefined
): ParsedStoredDeviceToken {
  if (!stored) {
    return { clientToken: null, cookieToken: null };
  }
  const trimmed = stored.trim().toLowerCase();
  if (!trimmed.includes('|') && !trimmed.startsWith('c:')) {
    return { clientToken: trimmed, cookieToken: null };
  }

  let clientToken: string | null = null;
  let cookieToken: string | null = null;
  for (const seg of trimmed.split('|')) {
    if (seg.startsWith('c:')) {
      clientToken = seg.slice(2) || null;
    } else if (seg.startsWith('k:')) {
      cookieToken = seg.slice(2) || null;
    }
  }
  return { clientToken, cookieToken };
}

export function formatDeviceShortLabel(
  stored: string | null | undefined
): string {
  if (!stored) return '-';
  const parsed = parseStoredDeviceToken(stored);
  const raw = parsed.clientToken ?? stored;
  return raw.slice(0, 12);
}
