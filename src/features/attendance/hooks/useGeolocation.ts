'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { GPS_TIMEOUT_MS } from '@/lib/constants';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import type { ApiResponse } from '@/types/attendance';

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

export function useGeolocation(enabled: boolean): GeolocationResult {
  const [state, setState] = useState<GeolocationState>('idle');
  const [coords, setCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
  } | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [addressLoading, setAddressLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastGeocodedKeyRef = useRef<string>('');

  const stopWatch = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const resolveAddress = useCallback(async (lat: number, lng: number) => {
    // 4 desimal (±11 m) cukup untuk alamat dan sama dengan kunci cache server;
    // koordinat penuh tidak perlu muncul di URL.
    const roundedLat = lat.toFixed(4);
    const roundedLng = lng.toFixed(4);
    const key = `${roundedLat},${roundedLng}`;
    if (lastGeocodedKeyRef.current === key) return;
    lastGeocodedKeyRef.current = key;

    setAddressLoading(true);
    try {
      const res = await fetch(
        `/api/geo/reverse?lat=${encodeURIComponent(roundedLat)}&lng=${encodeURIComponent(roundedLng)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const json = (await res.json()) as ApiResponse<{
        address: string;
        dms: string;
      }>;
      if (json.success && json.data?.address) {
        setAddress(json.data.address);
      }
    } catch {
      // Tetap tampilkan koordinat DMS jika reverse geocode sedang tidak tersedia
    } finally {
      setAddressLoading(false);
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
    setState('loading');
    setErrorMessage(null);

    const handleSuccess = (position: GeolocationPosition) => {
      const { latitude, longitude, accuracy } = position.coords;
      setCoords({ latitude, longitude, accuracy });
      setState('ready');
      setErrorMessage(null);
      void resolveAddress(latitude, longitude);
    };

    const handleError = (err: GeolocationPositionError) => {
      switch (err.code) {
        case err.PERMISSION_DENIED:
          setState('permission_denied');
          setErrorMessage(
            'Akses lokasi ditolak. Aktifkan izin lokasi agar absensi dapat dikirim.'
          );
          break;
        case err.TIMEOUT:
          setState('timeout');
          setErrorMessage(
            'Waktu pencarian GPS habis. Pastikan GPS HP menyala dan coba lagi.'
          );
          break;
        default:
          setState('unavailable');
          setErrorMessage(
            'Lokasi tidak dapat ditemukan. Pastikan GPS di HP Anda menyala.'
          );
          break;
      }
    };

    const options: PositionOptions = {
      enableHighAccuracy: true,
      timeout: GPS_TIMEOUT_MS,
      maximumAge: 0,
    };

    navigator.geolocation.getCurrentPosition(handleSuccess, handleError, options);
    watchIdRef.current = navigator.geolocation.watchPosition(
      handleSuccess,
      handleError,
      options
    );
  }, [resolveAddress, stopWatch]);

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
    address,
    addressLoading,
    errorMessage,
    refreshLocation: requestLocation,
  };
}
