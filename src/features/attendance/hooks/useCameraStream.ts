'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraState =
  | 'idle'
  | 'starting'
  | 'live'
  | 'permission_denied'
  | 'not_found'
  | 'busy_or_unreadable'
  | 'unsupported';

export interface CameraStreamResult {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  state: CameraState;
  cameraLabel: string;
  errorMessage: string | null;
  startCamera: () => Promise<void>;
  stopCamera: () => void;
}

function stopStreamTracks(stream: MediaStream | null) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

export function useCameraStream(enabled: boolean): CameraStreamResult {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const attemptSeqRef = useRef(0);
  const [state, setState] = useState<CameraState>('idle');
  const [cameraLabel, setCameraLabel] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    attemptSeqRef.current += 1;
    stopStreamTracks(streamRef.current);
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setState('idle');
    setErrorMessage(null);
  }, []);

  const startCamera = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setState('unsupported');
      setErrorMessage(
        'Browser Anda tidak mendukung akses kamera live. Gunakan Chrome atau Safari versi terbaru.'
      );
      return;
    }

    const seq = ++attemptSeqRef.current;
    stopStreamTracks(streamRef.current);
    streamRef.current = null;

    setState('starting');
    setErrorMessage(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'user' },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });

      if (seq !== attemptSeqRef.current) {
        stopStreamTracks(stream);
        return;
      }

      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      setCameraLabel(videoTrack?.label ?? '');

      const videoEl = videoRef.current;
      if (videoEl) {
        videoEl.srcObject = stream;
        videoEl.playsInline = true;
        videoEl.muted = true;
        if (videoEl.readyState < 1) {
          await new Promise<void>((resolve) => {
            const onReady = () => {
              videoEl.removeEventListener('loadedmetadata', onReady);
              resolve();
            };
            videoEl.addEventListener('loadedmetadata', onReady, { once: true });
            window.setTimeout(onReady, 500);
          });
        }
        if (seq !== attemptSeqRef.current) {
          stopStreamTracks(stream);
          streamRef.current = null;
          return;
        }
        await videoEl.play().catch(() => undefined);
      }

      if (seq !== attemptSeqRef.current) {
        stopStreamTracks(stream);
        streamRef.current = null;
        return;
      }

      setState('live');
      setErrorMessage(null);
    } catch (err) {
      if (seq !== attemptSeqRef.current) {
        return;
      }

      stopStreamTracks(streamRef.current);
      streamRef.current = null;

      const errorName = err instanceof Error ? err.name : '';

      if (
        errorName === 'NotAllowedError' ||
        errorName === 'PermissionDeniedError'
      ) {
        setState('permission_denied');
        setErrorMessage(
          'Akses kamera belum diizinkan. Absensi hanya bisa dilakukan dengan kamera live (tidak bisa upload dari galeri).'
        );
      } else if (
        errorName === 'NotFoundError' ||
        errorName === 'DevicesNotFoundError'
      ) {
        setState('not_found');
        setErrorMessage('Kamera depan tidak ditemukan pada perangkat ini.');
      } else {
        setState('busy_or_unreadable');
        setErrorMessage(
          'Kamera tidak dapat dibuka atau sedang digunakan aplikasi lain. Tutup aplikasi kamera lain lalu coba lagi.'
        );
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      const timer = window.setTimeout(() => {
        stopCamera();
      }, 0);
      return () => {
        window.clearTimeout(timer);
      };
    }

    const timer = window.setTimeout(() => {
      void startCamera();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      attemptSeqRef.current += 1;
      stopStreamTracks(streamRef.current);
      streamRef.current = null;
    };
  }, [enabled, startCamera, stopCamera]);

  return {
    videoRef,
    state,
    cameraLabel,
    errorMessage,
    startCamera,
    stopCamera,
  };
}
