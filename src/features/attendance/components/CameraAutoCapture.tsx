'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { COUNTDOWN_SECONDS } from '@/lib/constants';
import { PermissionGuideCard } from '@/features/attendance/components/PermissionGuideCard';
import type { GeolocationResult } from '@/features/attendance/hooks/useGeolocation';
import { useCameraStream } from '@/features/attendance/hooks/useCameraStream';
import {
  captureAndCompressFrame,
  type CapturedPhotoResult,
} from '@/features/attendance/utils/captureAndCompress';
import type {
  ApiResponse,
  AttendanceActionType,
  AttendanceSubmitResult,
  EmployeePublic,
} from '@/types/attendance';

interface CameraAutoCaptureProps {
  employee: EmployeePublic;
  actionType: AttendanceActionType;
  geo: GeolocationResult;
  deviceHash: string;
  timezone: string;
  requirePin: boolean;
  scheduleAllowed: boolean;
  scheduleBlockReason: string | null;
  onSuccess: (result: AttendanceSubmitResult, previewDataUrl: string) => void;
}

interface PendingSubmission {
  sessionToken: string;
  photo: CapturedPhotoResult;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  cameraLabel: string;
}

export function CameraAutoCapture({
  employee,
  actionType,
  geo,
  deviceHash,
  timezone,
  requirePin,
  scheduleAllowed,
  scheduleBlockReason,
  onSuccess,
}: CameraAutoCaptureProps) {
  const [pin, setPin] = useState('');
  const [countdown, setCountdown] = useState<number | null>(null);
  const [phase, setPhase] = useState<
    'ready' | 'requesting_session' | 'counting' | 'submitting'
  >('ready');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);
  const [pendingRetry, setPendingRetry] = useState<PendingSubmission | null>(
    null
  );

  const countdownTimerRef = useRef<number | null>(null);
  const cameraEnabled = scheduleAllowed && pendingRetry === null;
  const {
    videoRef,
    state: cameraState,
    cameraLabel,
    errorMessage: cameraErrorMessage,
    startCamera,
    stopCamera,
  } = useCameraStream(cameraEnabled);

  useEffect(() => {
    return () => {
      if (countdownTimerRef.current !== null) {
        window.clearInterval(countdownTimerRef.current);
      }
    };
  }, []);

  const submitPayload = useCallback(
    async (submission: PendingSubmission) => {
      setPhase('submitting');
      setErrorMessage(null);
      setIsNetworkError(false);

      const formData = new FormData();
      formData.append('sessionToken', submission.sessionToken);
      formData.append('employeeId', employee.id);
      formData.append('actionType', actionType);
      formData.append('latitude', String(submission.latitude));
      formData.append('longitude', String(submission.longitude));
      if (submission.accuracy !== null) {
        formData.append('gpsAccuracy', String(submission.accuracy));
      }
      if (deviceHash) {
        formData.append('deviceHash', deviceHash);
      }
      if (submission.cameraLabel) {
        formData.append('cameraLabel', submission.cameraLabel);
      }
      if (requirePin && pin.trim().length === 4) {
        formData.append('pin', pin.trim());
      }
      const extension =
        submission.photo.mimeType === 'image/webp' ? 'webp' : 'jpg';
      formData.append(
        'photo',
        submission.photo.blob,
        `absensi-${actionType}.${extension}`
      );

      try {
        const res = await fetch('/api/attendance/submit', {
          method: 'POST',
          body: formData,
        });

        const json = (await res.json()) as ApiResponse<AttendanceSubmitResult>;
        if (!res.ok || !json.success || !json.data) {
          setPendingRetry(null);
          setPhase('ready');
          setErrorMessage(
            json.error ?? 'Gagal mengirim absensi. Silakan coba lagi.'
          );
          await startCamera();
          return;
        }

        setPendingRetry(null);
        setPhase('ready');
        onSuccess(json.data, submission.photo.previewDataUrl);
      } catch {
        setIsNetworkError(true);
        setPendingRetry(submission);
        setPhase('ready');
        setErrorMessage(
          'Koneksi internet terganggu saat menyimpan absensi. Periksa sinyal Anda lalu coba kirim ulang.'
        );
      }
    },
    [actionType, deviceHash, employee.id, onSuccess, pin, requirePin, startCamera]
  );

  const handleStartCapture = async () => {
    if (
      geo.state !== 'ready' ||
      !geo.isWithinRadius ||
      geo.latitude === null ||
      geo.longitude === null
    ) {
      setErrorMessage('Lokasi GPS Anda belum valid atau masih di luar radius.');
      return;
    }

    if (cameraState !== 'live' || !videoRef.current) {
      setErrorMessage('Kamera live belum siap. Silakan tunggu atau aktifkan ulang.');
      return;
    }

    if (requirePin && !/^\d{4}$/.test(pin.trim())) {
      setErrorMessage('Masukkan PIN 4 digit angka terlebih dahulu.');
      return;
    }

    setErrorMessage(null);
    setIsNetworkError(false);
    setPhase('requesting_session');

    try {
      const sessionRes = await fetch('/api/attendance/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: employee.id,
          actionType,
          ...(requirePin ? { pin: pin.trim() } : {}),
        }),
      });

      const sessionJson = (await sessionRes.json()) as ApiResponse<{
        sessionToken: string;
        expiresAt: string;
      }>;

      if (!sessionRes.ok || !sessionJson.success || !sessionJson.data) {
        setPhase('ready');
        setErrorMessage(
          sessionJson.error ?? 'Gagal memulai sesi absensi kamera.'
        );
        return;
      }

      const sessionToken = sessionJson.data.sessionToken;
      setPhase('counting');
      setCountdown(COUNTDOWN_SECONDS);

      let remaining = COUNTDOWN_SECONDS;
      if (countdownTimerRef.current !== null) {
        window.clearInterval(countdownTimerRef.current);
      }

      countdownTimerRef.current = window.setInterval(() => {
        remaining -= 1;
        if (remaining > 0) {
          setCountdown(remaining);
          return;
        }

        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdown(null);

        const videoEl = videoRef.current;
        if (
          !videoEl ||
          videoEl.readyState < 2 ||
          geo.latitude === null ||
          geo.longitude === null
        ) {
          setPhase('ready');
          setErrorMessage(
            'Stream kamera terputus sebelum gambar diambil. Silakan coba lagi.'
          );
          return;
        }

        void (async () => {
          try {
            const captured = await captureAndCompressFrame({
              videoElement: videoEl,
              employeeName: employee.full_name,
              position: employee.position,
              actionType,
              distanceMeters: geo.distanceMeters ?? 0,
              timezone,
            });
            const capturedCameraLabel = cameraLabel;
            // Matikan kamera segera setelah frame berhasil diambil
            stopCamera();

            await submitPayload({
              sessionToken,
              photo: captured,
              latitude: geo.latitude!,
              longitude: geo.longitude!,
              accuracy: geo.accuracy,
              cameraLabel: capturedCameraLabel,
            });
          } catch (captureErr) {
            setPhase('ready');
            setErrorMessage(
              captureErr instanceof Error
                ? captureErr.message
                : 'Gagal mengambil foto dari kamera live.'
            );
          }
        })();
      }, 1000);
    } catch {
      setPhase('ready');
      setErrorMessage(
        'Koneksi internet terganggu saat menghubungi server. Periksa sinyal Anda lalu coba lagi.'
      );
    }
  };

  const isCheckIn = actionType === 'check_in';
  const pinValid = !requirePin || /^\d{4}$/.test(pin.trim());
  const canPressStart =
    phase === 'ready' &&
    scheduleAllowed &&
    geo.state === 'ready' &&
    geo.isWithinRadius &&
    cameraState === 'live' &&
    pinValid;

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Langkah 2 — {isCheckIn ? 'Foto Live Absen Masuk' : 'Foto Live Absen Pulang'}
          </h2>
          <p className="text-xs text-slate-500">
            Posisikan wajah di dalam bingkai oval (kamera depan langsung)
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
            isCheckIn
              ? 'bg-indigo-100 text-indigo-800'
              : 'bg-amber-100 text-amber-800'
          }`}
        >
          {isCheckIn ? (
            <>
              <LogIn className="h-3.5 w-3.5" />
              Absen Masuk
            </>
          ) : (
            <>
              <LogOut className="h-3.5 w-3.5" />
              Absen Pulang
            </>
          )}
        </span>
      </div>

      {!scheduleAllowed && scheduleBlockReason && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-950">
          <p className="font-semibold">
            {isCheckIn ? 'Absen Masuk Belum Dibuka / Sudah Tutup' : 'Absen Pulang Belum Tersedia'}
          </p>
          <p className="mt-1">{scheduleBlockReason}</p>
        </div>
      )}

      {pendingRetry ? (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <div className="flex items-start gap-2.5 text-amber-950">
            <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="text-xs leading-relaxed">
              <p className="font-semibold">Foto sudah diambil, menunggu pengiriman</p>
              <p className="mt-0.5">
                {errorMessage ??
                  'Koneksi internet terganggu. Tekan Kirim Ulang sebelum 60 detik atau ambil foto baru.'}
              </p>
            </div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={pendingRetry.photo.previewDataUrl}
            alt="Pratinjau foto absen yang menunggu dikirim"
            className="mx-auto aspect-[3/4] w-48 rounded-lg border border-amber-200 object-cover"
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              onClick={() => void submitPayload(pendingRetry)}
              disabled={phase === 'submitting'}
              className="min-h-12 flex-1 bg-indigo-600 text-white hover:bg-indigo-700"
            >
              {phase === 'submitting' ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Mengirim...
                </>
              ) : (
                <>
                  <RefreshCw className="mr-2 h-4 w-4" />
                  Kirim Ulang Absensi
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={phase === 'submitting'}
              onClick={() => {
                setPendingRetry(null);
                setErrorMessage(null);
                void startCamera();
              }}
              className="min-h-12"
            >
              Ambil Foto Baru
            </Button>
          </div>
        </div>
      ) : cameraState === 'permission_denied' ? (
        <PermissionGuideCard
          kind="camera_denied"
          message={cameraErrorMessage}
          onRetry={() => void startCamera()}
        />
      ) : cameraState === 'not_found' ||
        cameraState === 'busy_or_unreadable' ||
        cameraState === 'unsupported' ? (
        <PermissionGuideCard
          kind="camera_unavailable"
          message={cameraErrorMessage}
          onRetry={() => void startCamera()}
        />
      ) : (
        <div className="relative mx-auto aspect-[3/4] w-full max-w-[340px] overflow-hidden rounded-2xl bg-slate-900 shadow-inner">
          <video
            ref={videoRef}
            playsInline
            autoPlay
            muted
            className="h-full w-full -scale-x-100 object-cover"
          />

          {/* Panduan oval wajah tipis */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-[62%] w-[58%] rounded-[999px] border-2 border-dashed border-white/60 shadow-[0_0_0_9999px_rgba(15,23,42,0.22)]" />
          </div>

          {cameraState === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/70 text-white">
              <Loader2 className="h-8 w-8 animate-spin text-indigo-300" />
              <p className="mt-2 text-xs font-medium">Menyalakan kamera depan...</p>
            </div>
          )}

          {phase === 'counting' && countdown !== null && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/50 text-white backdrop-blur-[1px]">
              <span className="text-7xl font-black tracking-tight tabular-nums drop-shadow-lg">
                {countdown}
              </span>
              <p className="mt-2 rounded-full bg-black/50 px-3 py-1 text-xs font-medium">
                Tahan posisi wajah Anda...
              </p>
            </div>
          )}

          {phase === 'submitting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/70 text-white">
              <Loader2 className="h-9 w-9 animate-spin text-emerald-400" />
              <p className="mt-2 text-sm font-semibold">
                Menyimpan absensi ke server...
              </p>
            </div>
          )}

          <div className="pointer-events-none absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Kamera Live Aktif
          </div>
        </div>
      )}

      {requirePin && (
        <div className="space-y-1.5">
          <Label
            htmlFor="employee-pin"
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
          >
            <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
            PIN 4 Digit Keamanan
          </Label>
          <Input
            id="employee-pin"
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="Masukkan 4 digit PIN Anda"
            className="h-11 text-center text-lg tracking-[0.4em]"
          />
        </div>
      )}

      {errorMessage && !pendingRetry && (
        <div
          role="alert"
          className={`rounded-xl border p-3 text-xs leading-relaxed ${
            isNetworkError
              ? 'border-amber-200 bg-amber-50 text-amber-950'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {errorMessage}
        </div>
      )}

      {!pendingRetry && (
        <Button
          type="button"
          disabled={!canPressStart}
          onClick={() => void handleStartCapture()}
          className={`min-h-12 w-full text-base font-semibold text-white shadow-sm ${
            isCheckIn
              ? 'bg-indigo-600 hover:bg-indigo-700'
              : 'bg-amber-600 hover:bg-amber-700'
          }`}
        >
          {phase === 'requesting_session' ? (
            <>
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Menyiapkan Sesi...
            </>
          ) : phase === 'counting' ? (
            <>
              <Camera className="mr-2 h-5 w-5" />
              Mengambil Foto ({countdown ?? 1})...
            </>
          ) : phase === 'submitting' ? (
            <>
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Menyimpan Absensi...
            </>
          ) : (
            <>
              <Camera className="mr-2 h-5 w-5" />
              {isCheckIn
                ? 'Mulai Absen Masuk Sekarang'
                : 'Mulai Absen Pulang Sekarang'}
            </>
          )}
        </Button>
      )}
    </div>
  );
}
