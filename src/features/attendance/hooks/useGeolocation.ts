'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GPS_LOW_ACCURACY_THRESHOLD_METERS,
  GPS_TIMEOUT_MS,
} from '@/lib/constants';
import { haversineDistanceMeters } from '@/lib/geo/haversine';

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
  distanceMeters: number | null;
  isWithinRadius: boolean;
  isLowAccuracy: boolean;
  errorMessage: string | null;
  refreshLocation: () => void;
}

export function useGeolocation(
  officeLat: number | null,
  officeLng: number | null,
  radiusMeters: number | null,
  enabled: boolean
): GeolocationResult {
  const [state, setState] = useState<GeolocationState>('idle');
  const [coords, setCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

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
      setCoords({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
      });
      setState('ready');
      setErrorMessage(null);
    };

    const handleError = (err: GeolocationPositionError) => {
      switch (err.code) {
        case err.PERMISSION_DENIED:
          setState('permission_denied');
          setErrorMessage(
            'Akses lokasi ditolak. Absensi wajib menyalakan lokasi GPS.'
          );
          break;
        case err.TIMEOUT:
          setState('timeout');
          setErrorMessage(
            'Waktu pencarian lokasi habis. Pastikan GPS HP menyala dan coba di area yang lebih terbuka.'
          );
          break;
        default:
          setState('unavailable');
          setErrorMessage(
            'Lokasi tidak dapat ditemukan. Pastikan GPS di HP Anda menyala dan coba pindah ke area yang lebih terbuka.'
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

  const distanceMeters =
    coords && officeLat !== null && officeLng !== null
      ? haversineDistanceMeters(
          coords.latitude,
          coords.longitude,
          officeLat,
          officeLng
        )
      : null;

  const isWithinRadius =
    distanceMeters !== null && radiusMeters !== null
      ? distanceMeters <= radiusMeters
      : false;

  const isLowAccuracy =
    coords !== null && coords.accuracy > GPS_LOW_ACCURACY_THRESHOLD_METERS;

  return {
    state,
    latitude: coords?.latitude ?? null,
    longitude: coords?.longitude ?? null,
    accuracy: coords?.accuracy ?? null,
    distanceMeters,
    isWithinRadius,
    isLowAccuracy,
    errorMessage,
    refreshLocation: requestLocation,
  };
}
