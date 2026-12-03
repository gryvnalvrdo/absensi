'use client';

import { useEffect, useState } from 'react';
import { DEVICE_ID_STORAGE_KEY } from '@/lib/constants';

function fallbackHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

export function useDeviceHash(): string {
  const [deviceHash, setDeviceHash] = useState<string>('');

  useEffect(() => {
    let cancelled = false;

    async function compute() {
      try {
        let seed = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
        if (!seed) {
          seed =
            typeof crypto !== 'undefined' &&
            typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
          window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, seed);
        }

        const w = window.screen?.width ?? 0;
        const h = window.screen?.height ?? 0;
        const normalizedScreen = `${Math.min(w, h)}x${Math.max(w, h)}`;

        const rawFingerprint = [
          seed,
          navigator.platform ?? '',
          normalizedScreen,
        ].join('|');

        if (typeof crypto !== 'undefined' && crypto.subtle) {
          const encoded = new TextEncoder().encode(rawFingerprint);
          const digest = await crypto.subtle.digest('SHA-256', encoded);
          const hex = Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('')
            .slice(0, 32);
          if (!cancelled) setDeviceHash(hex);
          return;
        }

        if (!cancelled) setDeviceHash(fallbackHash(rawFingerprint));
      } catch {
        if (!cancelled) setDeviceHash(fallbackHash(navigator.userAgent ?? 'web'));
      }
    }

    void compute();
    return () => {
      cancelled = true;
    };
  }, []);

  return deviceHash;
}
