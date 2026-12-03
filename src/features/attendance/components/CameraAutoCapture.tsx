'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  KeyRound,
  Loader2,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PermissionGuideCard } from '@/features/attendance/components/PermissionGuideCard';
import { useCameraStream } from '@/features/attendance/hooks/useCameraStream';
import type { GeolocationResult } from '@/features/attendance/hooks/useGeolocation';
import {
  captureAndCompressFrame,
  type CapturedPhotoResult,
} from '@/features/attendance/utils/captureAndCompress';
import { COUNTDOWN_SECONDS } from '@/lib/constants';
import type {
  ApiResponse,
  AttendanceActionType,
  AttendanceSubmitResult,
  EmployeePublic,
} from '@/types/attendance';

interface CameraAutoCaptureProps {
  fullName: string;
  position: string;
  actionType: AttendanceActionType;
  geo: GeolocationResult;
  deviceHash: string;
  timezone: string;
  requirePin: boolean;
  onSuccess: (result: AttendanceSubmitResult, previewDataUrl: string) => void;
}

interface PendingSubmission {
  sessionToken: string;
  employee: EmployeePublic;
  photo: CapturedPhotoResult;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  cameraLabel: string;
}

export function CameraAutoCapture({
  fullName,
  position,
  actionType,
  geo,
  deviceHash,
  timezone,
  requirePin,
  onSuccess,
}: CameraAutoCaptureProps) {
  const [isCameraRequested, setIsCameraRequested] = useState(false);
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

  const cameraFrameRef = useRef<HTMLDivElement | null>(null);
  const countdownTimerRef = useRef<number | null>(null);

  const cameraEnabled = isCameraRequested && pendingRetry === null;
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
      formData.append('employeeId', submission.employee.id);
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
      if (timezone) {
        formData.append('clientTimezone', timezone);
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
          if (isCameraRequested) {
            await startCamera();
          }
          return;
        }

        setPendingRetry(null);
        setPhase('ready');
        setIsCameraRequested(false);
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
    [
      actionType,
      deviceHash,
      isCameraRequested,
      onSuccess,
      pin,
      requirePin,
      startCamera,
      timezone,
    ]
  );

  const normalizedName = fullName.trim().replace(/\s+/g, ' ');
  const normalizedPosition = position.trim().replace(/\s+/g, ' ');
  const isNameValid = normalizedName.length >= 2;
  const isPositionValid = normalizedPosition.length >= 2;
  const isGpsValid =
    geo.state === 'ready' &&
    geo.latitude !== null &&
    geo.longitude !== null;
  const isCameraReady = isCameraRequested && cameraState === 'live';
  const pinValid = !requirePin || /^\d{4}$/.test(pin.trim());

  const missingRequirementMessage = !isNameValid
    ? 'Isi Nama Lengkap terlebih dahulu.'
    : !isPositionValid
      ? 'Isi Jabatan terlebih dahulu.'
      : !isGpsValid
        ? 'Lokasi belum tercatat — wajib deteksi GPS agar bisa dikirim.'
        : !isCameraRequested
          ? 'Ketuk "Buka Kamera" untuk mengambil foto langsung.'
          : cameraState !== 'live'
            ? 'Menunggu kamera siap...'
            : !pinValid
              ? 'Masukkan 4 digit PIN keamanan.'
              : null;

  const canPressSubmit =
    phase === 'ready' &&
    isNameValid &&
    isPositionValid &&
    isGpsValid &&
    isCameraReady &&
    pinValid;

  const handleStartCapture = async () => {
    if (!canPressSubmit || !videoRef.current) {
      setErrorMessage(
        missingRequirementMessage ?? 'Lengkapi seluruh data wajib terlebih dahulu.'
      );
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
          fullName: normalizedName,
          position: normalizedPosition,
          actionType,
          clientTimezone: timezone,
          latitude: geo.latitude ?? undefined,
          longitude: geo.longitude ?? undefined,
          ...(requirePin ? { pin: pin.trim() } : {}),
        }),
      });

      const sessionJson = (await sessionRes.json()) as ApiResponse<{
        sessionToken: string;
        expiresAt: string;
        employee: EmployeePublic;
      }>;

      if (!sessionRes.ok || !sessionJson.success || !sessionJson.data) {
        setPhase('ready');
        setErrorMessage(
          sessionJson.error ?? 'Gagal memulai sesi absensi kamera.'
        );
        return;
      }

      const { sessionToken, employee } = sessionJson.data;
      cameraFrameRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });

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
            const dms = geo.dmsText ?? `${geo.latitude!.toFixed(5)}, ${geo.longitude!.toFixed(5)}`;
            const captured = await captureAndCompressFrame({
              videoElement: videoEl,
              employeeName: employee.full_name,
              position: employee.position,
              actionType,
              locationText: geo.address ?? dms,
              dmsCoords: dms,
              timezone,
            });
            const capturedCameraLabel = cameraLabel;
            stopCamera();

            await submitPayload({
              sessionToken,
              employee,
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

  return (
    <>
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <Label className="text-sm font-semibold text-slate-900">
              Foto Kamera Langsung <span className="text-red-500">*</span>
            </Label>
            <p className="text-xs text-slate-500">
              Diambil langsung dari kamera depan (tidak bisa upload galeri).
            </p>
          </div>
          {isCameraRequested && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={phase !== 'ready'}
              onClick={() => {
                setIsCameraRequested(false);
                stopCamera();
              }}
              className="h-8 px-2.5 text-xs text-slate-600"
            >
              <CameraOff className="mr-1 h-3.5 w-3.5" />
              Tutup
            </Button>
          )}
        </div>

        <div ref={cameraFrameRef}>
          {pendingRetry ? (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-start gap-2.5 text-amber-950">
                <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold">
                    Foto siap, menunggu koneksi internet
                  </p>
                  <p className="mt-0.5">
                    {errorMessage ??
                      'Tekan Kirim Ulang untuk menyelesaikan absensi.'}
                  </p>
                </div>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={pendingRetry.photo.previewDataUrl}
                alt="Pratinjau foto absen"
                className="mx-auto aspect-[3/4] w-44 rounded-lg border border-amber-200 object-cover"
              />
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  onClick={() => void submitPayload(pendingRetry)}
                  disabled={phase === 'submitting'}
                  className="min-h-12 flex-1 bg-blue-700 text-white hover:bg-blue-800"
                >
                  {phase === 'submitting' ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Mengirim...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="mr-2 h-4 w-4" />
                      Kirim Ulang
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
                    setIsCameraRequested(true);
                  }}
                  className="min-h-12"
                >
                  Ambil Ulang
                </Button>
              </div>
            </div>
          ) : !isCameraRequested ? (
            <div className="relative flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 rounded-xl bg-slate-900 px-4 text-center text-white">
              {/* Garis sudut viewfinder */}
              <span className="pointer-events-none absolute top-3 left-3 h-5 w-5 rounded-tl-md border-t-2 border-l-2 border-white/40" />
              <span className="pointer-events-none absolute top-3 right-3 h-5 w-5 rounded-tr-md border-t-2 border-r-2 border-white/40" />
              <span className="pointer-events-none absolute bottom-3 left-3 h-5 w-5 rounded-bl-md border-b-2 border-l-2 border-white/40" />
              <span className="pointer-events-none absolute right-3 bottom-3 h-5 w-5 rounded-br-md border-r-2 border-b-2 border-white/40" />

              <Camera className="h-9 w-9 text-slate-300" />
              <p className="max-w-xs text-xs text-slate-300">
                Ketuk tombol di bawah untuk menyalakan kamera depan Anda.
              </p>
              <Button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setIsCameraRequested(true);
                }}
                className="min-h-11 bg-white px-5 text-sm font-semibold text-slate-900 hover:bg-slate-100"
              >
                <Camera className="mr-2 h-4 w-4" />
                Buka Kamera
              </Button>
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
            <div className="relative mx-auto aspect-[3/4] max-h-[340px] w-full max-w-[290px] overflow-hidden rounded-xl bg-slate-900">
              <video
                ref={videoRef}
                playsInline
                autoPlay
                muted
                className="h-full w-full -scale-x-100 object-cover"
              />

              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-[64%] w-[60%] rounded-[999px] border-2 border-dashed border-white/60 shadow-[0_0_0_9999px_rgba(15,23,42,0.2)]" />
              </div>

              {cameraState === 'starting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/75 text-white">
                  <Loader2 className="h-7 w-7 animate-spin text-blue-300" />
                  <p className="mt-2 text-xs">Menyalakan kamera...</p>
                </div>
              )}

              {phase === 'counting' && countdown !== null && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/50 text-white backdrop-blur-[1px]">
                  <span className="text-7xl font-black tracking-tight tabular-nums drop-shadow-lg">
                    {countdown}
                  </span>
                  <p className="mt-2 rounded-full bg-black/55 px-3 py-1 text-xs font-medium">
                    Tahan posisi wajah...
                  </p>
                </div>
              )}

              {phase === 'submitting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 text-white">
                  <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
                  <p className="mt-2 text-sm font-semibold">
                    Menyimpan absensi...
                  </p>
                </div>
              )}

              <div className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Live
              </div>
            </div>
          )}
        </div>

        {requirePin && (
          <div className="space-y-1.5 pt-1">
            <Label
              htmlFor="employee-pin"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
            >
              <KeyRound className="h-3.5 w-3.5 text-blue-700" />
              PIN 4 Digit Keamanan
            </Label>
            <Input
              id="employee-pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={4}
              value={pin}
              onChange={(e) =>
                setPin(e.target.value.replace(/\D/g, '').slice(0, 4))
              }
              placeholder="••••"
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
      </section>

      {!pendingRetry && (
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-slate-200 bg-white/95 px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:static sm:mx-0 sm:rounded-xl sm:border sm:p-4 sm:shadow-xs">
          {missingRequirementMessage && (
            <p className="mb-2 text-center text-xs text-slate-600">
              {missingRequirementMessage}
            </p>
          )}
          <Button
            type="button"
            disabled={!canPressSubmit}
            onClick={() => void handleStartCapture()}
            className={`min-h-12 w-full text-base font-semibold text-white shadow-xs ${
              isCheckIn
                ? 'bg-blue-700 hover:bg-blue-800'
                : 'bg-emerald-700 hover:bg-emerald-800'
            }`}
          >
            {phase === 'requesting_session' ? (
              <>
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                Menyiapkan...
              </>
            ) : phase === 'counting' ? (
              <>
                <Camera className="mr-2 h-5 w-5" />
                Mengambil Foto ({countdown ?? 1})...
              </>
            ) : phase === 'submitting' ? (
              <>
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                Menyimpan...
              </>
            ) : isCheckIn ? (
              'Kirim Absen Masuk'
            ) : (
              'Kirim Absen Pulang'
            )}
          </Button>
        </div>
      )}
    </>
  );
}
