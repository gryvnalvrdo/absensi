'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  CircleAlert,
  KeyRound,
  Loader2,
  RefreshCw,
  Send,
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
    ]
  );

  const normalizedName = fullName.trim().replace(/\s+/g, ' ');
  const normalizedPosition = position.trim().replace(/\s+/g, ' ');
  const isNameValid = normalizedName.length >= 2;
  const isPositionValid = normalizedPosition.length >= 2;
  const isGpsValid =
    geo.state === 'ready' &&
    geo.isWithinRadius &&
    geo.latitude !== null &&
    geo.longitude !== null;
  const isCameraReady = isCameraRequested && cameraState === 'live';
  const pinValid = !requirePin || /^\d{4}$/.test(pin.trim());

  const missingRequirementMessage = !isNameValid
    ? 'Lengkapi Nama Lengkap Anda terlebih dahulu.'
    : !isPositionValid
      ? 'Lengkapi Jabatan Anda terlebih dahulu.'
      : geo.state !== 'ready'
        ? 'Lokasi belum tercatat — wajib deteksi GPS agar bisa dikumpulkan.'
        : !geo.isWithinRadius
          ? `Lokasi Anda berada di luar radius (${geo.distanceMeters ?? 0}m) — tidak bisa dikumpulkan.`
          : !isCameraRequested
            ? 'Tekan "Buka Kamera Langsung" untuk mengambil foto verifikasi.'
            : cameraState !== 'live'
              ? 'Kamera live belum siap — izinkan atau aktifkan kamera.'
              : !pinValid
                ? 'Masukkan PIN 4 digit keamanan.'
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
        missingRequirementMessage ?? 'Lengkapi seluruh syarat wajib terlebih dahulu.'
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
            const captured = await captureAndCompressFrame({
              videoElement: videoEl,
              employeeName: employee.full_name,
              position: employee.position,
              actionType,
              distanceMeters: geo.distanceMeters ?? 0,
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
  const checklist = [
    { label: 'Nama', ok: isNameValid },
    { label: 'Jabatan', ok: isPositionValid },
    { label: 'Lokasi GPS', ok: isGpsValid },
    { label: 'Kamera Live', ok: isCameraReady },
  ];

  return (
    <>
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Foto Kamera Langsung
            </h2>
            <p className="text-xs text-slate-500">
              Wajib menggunakan kamera depan langsung (tanpa upload galeri).
            </p>
          </div>
          {isCameraRequested && (
            <Button
              type="button"
              variant="ghost"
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
                    Foto sudah diambil, menunggu pengiriman
                  </p>
                  <p className="mt-0.5">
                    {errorMessage ??
                      'Koneksi internet terganggu. Tekan Kirim Ulang atau ambil foto baru.'}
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
                    setIsCameraRequested(true);
                  }}
                  className="min-h-12"
                >
                  Ambil Foto Baru
                </Button>
              </div>
            </div>
          ) : !isCameraRequested ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-5 py-9 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-indigo-100 text-indigo-700">
                <Camera className="h-7 w-7" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">
                  Kamera Belum Dibuka
                </p>
                <p className="max-w-xs text-xs leading-relaxed text-slate-500">
                  Ketuk tombol di bawah untuk membuka kamera depan secara
                  langsung sebelum mengumpulkan absensi.
                </p>
              </div>
              <Button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setIsCameraRequested(true);
                }}
                className="min-h-12 w-full max-w-xs bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                <Camera className="mr-2 h-4 w-4" />
                Buka Kamera Langsung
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
            <div className="relative mx-auto aspect-[3/4] w-full max-w-[330px] overflow-hidden rounded-2xl bg-slate-900 shadow-inner">
              <video
                ref={videoRef}
                playsInline
                autoPlay
                muted
                className="h-full w-full -scale-x-100 object-cover"
              />

              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-[62%] w-[58%] rounded-[999px] border-2 border-dashed border-white/65 shadow-[0_0_0_9999px_rgba(15,23,42,0.22)]" />
              </div>

              {cameraState === 'starting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/75 text-white">
                  <Loader2 className="h-8 w-8 animate-spin text-indigo-300" />
                  <p className="mt-2 text-xs font-medium">
                    Menyalakan kamera depan...
                  </p>
                </div>
              )}

              {phase === 'counting' && countdown !== null && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/50 text-white backdrop-blur-[1px]">
                  <span className="text-7xl font-black tracking-tight tabular-nums drop-shadow-lg">
                    {countdown}
                  </span>
                  <p className="mt-2 rounded-full bg-black/55 px-3 py-1 text-xs font-medium">
                    Tahan posisi wajah Anda...
                  </p>
                </div>
              )}

              {phase === 'submitting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 text-white">
                  <Loader2 className="h-9 w-9 animate-spin text-emerald-400" />
                  <p className="mt-2 text-sm font-semibold">
                    Menyimpan absensi ke server...
                  </p>
                </div>
              )}

              <div className="pointer-events-none absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Kamera Live Aktif
              </div>
            </div>
          )}
        </div>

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
              onChange={(e) =>
                setPin(e.target.value.replace(/\D/g, '').slice(0, 4))
              }
              placeholder="Masukkan 4 digit PIN Anda"
              className="h-12 text-center text-lg tracking-[0.4em]"
            />
          </div>
        )}

        {/* Ringkasan Syarat Wajib */}
        <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
          {checklist.map((item) => (
            <div
              key={item.label}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium ${
                item.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-slate-50 text-slate-500'
              }`}
            >
              {item.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              ) : (
                <CircleAlert className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              )}
              <span className="truncate">{item.label}</span>
            </div>
          ))}
        </div>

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
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-slate-200 bg-white/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:static sm:mx-0 sm:rounded-2xl sm:border sm:p-4 sm:shadow-xs">
          {missingRequirementMessage && (
            <p className="mb-2 text-center text-xs font-medium text-amber-800">
              {missingRequirementMessage}
            </p>
          )}
          <Button
            type="button"
            disabled={!canPressSubmit}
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
                <Send className="mr-2 h-4 w-4" />
                {isCheckIn ? 'Kumpulkan Absen Masuk' : 'Kumpulkan Absen Pulang'}
              </>
            )}
          </Button>
        </div>
      )}
    </>
  );
}
