'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { GPS_TIMEOUT_MS } from '@/lib/constants';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';

export type GeolocationState =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'permission_denied'
  | 'unavailable'
  | 'timeout'
  | 'unsupported';

export interface GeolocationResult {
  state: GeolocationState;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  dmsText: string | null;
  address: string | null;
  addressLoading: boolean;
  errorMessage: string | null;
  refreshLocation: () => void;
}

const FRESH_FIX_GRACE_MS = 60_000;

export function useGeolocation(enabled: boolean): GeolocationResult {
  const [state, setState] = useState<GeolocationState>('idle');
  const [coords, setCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const requestSeqRef = useRef(0);
  const lastGoodFixAtRef = useRef(0);

  const stopWatch = useCallback(() => {
    requestSeqRef.current += 1;
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const requestLocation = useCallback(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setState('unsupported');
      setErrorMessage(
        'Browser atau perangkat Anda tidak mendukung akses lokasi GPS.'
      );
      return;
    }

    stopWatch();
    const seq = ++requestSeqRef.current;
    lastGoodFixAtRef.current = 0;
    setState('loading');
    setErrorMessage(null);

    const handleSuccess = (position: GeolocationPosition) => {
      if (seq !== requestSeqRef.current) return;
      const { latitude, longitude, accuracy } = position.coords;
      lastGoodFixAtRef.current = Date.now();
      setCoords({ latitude, longitude, accuracy });
      setState('ready');
      setErrorMessage(null);
    };

    const handleError = (err: GeolocationPositionError) => {
      if (seq !== requestSeqRef.current) return;

      if (err.code === err.PERMISSION_DENIED) {
        stopWatch();
        lastGoodFixAtRef.current = 0;
        setState('permission_denied');
        setErrorMessage(
          'Akses lokasi ditolak. Aktifkan izin lokasi agar absensi dapat dikirim.'
        );
        return;
      }

      // Pertahankan posisi ready jika belum lama menerima koordinat valid
      // agar flicker/timeout sesaat dari watchPosition tidak menutup kamera.
      if (
        lastGoodFixAtRef.current > 0 &&
        Date.now() - lastGoodFixAtRef.current < FRESH_FIX_GRACE_MS
      ) {
        return;
      }

      if (err.code === err.TIMEOUT) {
        setState('timeout');
        setErrorMessage(
          'Waktu pencarian GPS habis. Pastikan GPS HP menyala dan coba lagi.'
        );
      } else {
        setState('unavailable');
        setErrorMessage(
          'Lokasi tidak dapat ditemukan. Pastikan GPS di HP Anda menyala.'
        );
      }
    };

    const options: PositionOptions = {
      enableHighAccuracy: true,
      timeout: GPS_TIMEOUT_MS,
      maximumAge: 0,
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      handleSuccess,
      handleError,
      options
    );
  }, [stopWatch]);

  useEffect(() => {
    if (!enabled) {
      stopWatch();
      return;
    }
    const timer = window.setTimeout(() => {
      requestLocation();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      stopWatch();
    };
  }, [enabled, requestLocation, stopWatch]);

  const dmsText = coords
    ? formatDecimalToDms(coords.latitude, coords.longitude)
    : null;

  return {
    state,
    latitude: coords?.latitude ?? null,
    longitude: coords?.longitude ?? null,
    accuracy: coords?.accuracy ?? null,
    dmsText,
    address: null,
    addressLoading: false,
    errorMessage,
    refreshLocation: requestLocation,
  };
}
