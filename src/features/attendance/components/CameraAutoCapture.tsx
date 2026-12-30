'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Loader2,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { PermissionGuideCard } from '@/features/attendance/components/PermissionGuideCard';
import { useCameraStream } from '@/features/attendance/hooks/useCameraStream';
import { useBeforeUnloadGuard } from '@/hooks/useUnsavedGuard';
import type { GeolocationResult } from '@/features/attendance/hooks/useGeolocation';
import {
  captureAndCompressFrame,
  type CapturedPhotoResult,
} from '@/features/attendance/utils/captureAndCompress';
import {
  validateCompleteFullNameInput,
  validateEmployeePositionInput,
} from '@/lib/attendance/personName';
import { COUNTDOWN_SECONDS } from '@/lib/constants';
import type {
  ApiResponse,
  AttendanceActionType,
  AttendanceSubmitResult,
  EmployeePublic,
  LocationVerificationResult,
} from '@/types/attendance';

interface CameraAutoCaptureProps {
  employeeId?: string | null;
  fullName: string;
  position: string;
  needsFullName?: boolean;
  needsPosition?: boolean;
  actionType: AttendanceActionType;
  geo: GeolocationResult;
  locationVerification?: LocationVerificationResult | null;
  locationLabel?: string | null;
  deviceHash: string;
  timezone: string;
  statusBlockReason?: string | null;
  autoStart?: boolean;
  isGeofenceExempt?: boolean;
  onSuccess: (result: AttendanceSubmitResult, previewDataUrl: string) => void;
  onConflictRefresh?: () => void;
  onMissingField?: (field: 'fullName' | 'position') => void;
}

interface PendingSubmission {
  sessionToken: string;
  sessionProof: string;
  employee: EmployeePublic;
  submittedFullName?: string;
  submittedPosition?: string;
  photo: CapturedPhotoResult;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  cameraLabel: string;
}

export function CameraAutoCapture({
  employeeId,
  fullName,
  position,
  needsFullName = false,
  needsPosition = false,
  actionType,
  geo,
  locationVerification,
  locationLabel,
  deviceHash,
  timezone,
  statusBlockReason,
  autoStart = false,
  isGeofenceExempt = false,
  onSuccess,
  onConflictRefresh,
  onMissingField,
}: CameraAutoCaptureProps) {
  const [isCameraRequested, setIsCameraRequested] = useState(false);
  const [userClosedCamera, setUserClosedCamera] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [phase, setPhase] = useState<'ready' | 'counting' | 'submitting'>(
    'ready'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isNetworkError, setIsNetworkError] = useState(false);
  const [pendingRetry, setPendingRetry] = useState<PendingSubmission | null>(
    null
  );

  useBeforeUnloadGuard(phase !== 'ready');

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

  // Bawa pratinjau ke tengah layar agar tidak tertutup bar tombol sticky di HP.
  useEffect(() => {
    if (!isCameraRequested || cameraState !== 'live') return;
    cameraFrameRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [cameraState, isCameraRequested]);

  const submitPayload = useCallback(
    async (submission: PendingSubmission) => {
      setPhase('submitting');
      setErrorMessage(null);
      setIsNetworkError(false);

      const formData = new FormData();
      formData.append('sessionToken', submission.sessionToken);
      formData.append('sessionProof', submission.sessionProof);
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
      if (submission.submittedFullName) {
        formData.append('fullName', submission.submittedFullName);
      }
      if (submission.submittedPosition) {
        formData.append('position', submission.submittedPosition);
      }
      if (submission.cameraLabel) {
        formData.append('cameraLabel', submission.cameraLabel);
      }
      if (timezone) {
        formData.append('clientTimezone', timezone);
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
          if (res.status === 409) {
            stopCamera();
            setIsCameraRequested(false);
            onConflictRefresh?.();
          } else if (isCameraRequested) {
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
      onConflictRefresh,
      onSuccess,
      startCamera,
      stopCamera,
      timezone,
    ]
  );

  const hasSelectedEmployee = Boolean(employeeId);
  const normalizedName = fullName.trim().replace(/\s+/g, ' ');
  const normalizedPosition = position.trim().replace(/\s+/g, ' ');
  const nameValidation = needsFullName
    ? validateCompleteFullNameInput(fullName)
    : null;
  const positionValidation = needsPosition
    ? validateEmployeePositionInput(position)
    : null;
  const isNameValid =
    hasSelectedEmployee &&
    (needsFullName
      ? Boolean(nameValidation?.valid)
      : normalizedName.length >= 2);
  const isPositionValid = needsPosition
    ? Boolean(positionValidation?.valid)
    : true;
  const isGpsValid =
    geo.state === 'ready' &&
    geo.latitude !== null &&
    geo.longitude !== null;
  const isDeviceReady = deviceHash.trim().length >= 12;
  const isCameraReady = isCameraRequested && cameraState === 'live';
  const geofenceBlockReason =
    !isGeofenceExempt &&
    isGpsValid &&
    locationVerification &&
    !locationVerification.allowed
      ? (locationVerification.reason ?? 'Di luar area kantor.')
      : null;
  const effectiveBlockReason = statusBlockReason ?? geofenceBlockReason;

  // Buka kamera otomatis saat pengguna sudah terkonfirmasi di dalam radius
  useEffect(() => {
    if (
      !autoStart ||
      userClosedCamera ||
      isCameraRequested ||
      pendingRetry !== null ||
      Boolean(effectiveBlockReason) ||
      !hasSelectedEmployee ||
      !isNameValid ||
      !isPositionValid ||
      !isGpsValid ||
      !isDeviceReady
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      setIsCameraRequested(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    autoStart,
    effectiveBlockReason,
    hasSelectedEmployee,
    isCameraRequested,
    isDeviceReady,
    isGpsValid,
    isNameValid,
    isPositionValid,
    pendingRetry,
    userClosedCamera,
  ]);

  // Tutup kamera jika kondisi terblokir muncul saat kamera sedang terbuka
  useEffect(() => {
    if (!effectiveBlockReason || !isCameraRequested) return;
    const timer = window.setTimeout(() => {
      setIsCameraRequested(false);
      stopCamera();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [effectiveBlockReason, isCameraRequested, stopCamera]);

  const missingRequirementMessage = effectiveBlockReason
    ? effectiveBlockReason
    : !hasSelectedEmployee
      ? 'Pilih nama karyawan terlebih dahulu.'
      : !isNameValid
        ? nameValidation && !nameValidation.valid
          ? nameValidation.error
          : 'Masukkan nama lengkap Anda terlebih dahulu.'
        : !isPositionValid
          ? positionValidation && !positionValidation.valid
            ? positionValidation.error
            : 'Isi jabatan/posisi Anda terlebih dahulu.'
          : !isGpsValid
            ? 'Lokasi GPS belum tercatat.'
            : !isDeviceReady
              ? 'Menyiapkan identitas perangkat...'
              : !isCameraRequested
                ? 'Ketuk "Buka Kamera" untuk mengambil foto langsung.'
                : cameraState !== 'live'
                  ? 'Menunggu kamera siap...'
                  : null;

  const canPressSubmit =
    phase === 'ready' &&
    !effectiveBlockReason &&
    hasSelectedEmployee &&
    isNameValid &&
    isPositionValid &&
    isGpsValid &&
    isDeviceReady &&
    isCameraReady;

  const isOnlyIdentityMissing =
    phase === 'ready' &&
    !effectiveBlockReason &&
    (!hasSelectedEmployee || !isNameValid || !isPositionValid);

  const handleStartCapture = async () => {
    if (!canPressSubmit || !videoRef.current) {
      if (!effectiveBlockReason) {
        if (!hasSelectedEmployee || !isNameValid) {
          onMissingField?.('fullName');
        } else if (!isPositionValid) {
          onMissingField?.('position');
        }
      }
      setErrorMessage(
        missingRequirementMessage ?? 'Lengkapi seluruh data wajib terlebih dahulu.'
      );
      return;
    }

    setErrorMessage(null);
    setIsNetworkError(false);
    cameraFrameRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });

    setPhase('counting');
    setCountdown(COUNTDOWN_SECONDS);

    let aborted = false;

    const sessionPromise = fetch('/api/attendance/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employeeId: employeeId || undefined,
        fullName: normalizedName,
        position: normalizedPosition,
        actionType,
        deviceHash: deviceHash.trim(),
        clientTimezone: timezone,
        latitude: geo.latitude!,
        longitude: geo.longitude!,
        gpsAccuracy: geo.accuracy ?? undefined,
      }),
    }).then(async (sessionRes) => {
      const sessionJson = (await sessionRes.json()) as ApiResponse<{
        sessionToken: string;
        sessionProof: string;
        expiresAt: string;
        employee: EmployeePublic;
      }>;
      return { sessionRes, sessionJson };
    });

    const handleSessionFailure = (status: number, message?: string) => {
      if (aborted) return;
      aborted = true;
      if (countdownTimerRef.current !== null) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      setCountdown(null);
      setPhase('ready');
      setErrorMessage(message ?? 'Gagal memulai sesi absensi kamera.');
      if (status === 409 || status === 403) {
        stopCamera();
        setIsCameraRequested(false);
        onConflictRefresh?.();
      }
    };

    sessionPromise.then(
      ({ sessionRes, sessionJson }) => {
        if (!sessionRes.ok || !sessionJson.success || !sessionJson.data) {
          handleSessionFailure(sessionRes.status, sessionJson.error);
        }
      },
      () => {
        if (aborted) return;
        aborted = true;
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdown(null);
        setPhase('ready');
        setErrorMessage(
          'Koneksi internet terganggu saat menghubungi server. Periksa sinyal Anda lalu coba lagi.'
        );
      }
    );

    let remaining = COUNTDOWN_SECONDS;
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
    }

    countdownTimerRef.current = window.setInterval(() => {
      if (aborted) return;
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

      void (async () => {
        try {
          const { sessionRes, sessionJson } = await sessionPromise;
          if (aborted) return;

          if (!sessionRes.ok || !sessionJson.success || !sessionJson.data) {
            handleSessionFailure(sessionRes.status, sessionJson.error);
            return;
          }

          const { sessionToken, sessionProof, employee } = sessionJson.data;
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

          const dms =
            geo.dmsText ??
            `${geo.latitude.toFixed(5)}, ${geo.longitude.toFixed(5)}`;
          const captured = await captureAndCompressFrame({
            videoElement: videoEl,
            employeeName: employee.full_name,
            position: employee.position,
            actionType,
            locationText: locationLabel ?? dms,
            dmsCoords: dms,
            timezone,
          });
          const capturedCameraLabel = cameraLabel;
          stopCamera();

          await submitPayload({
            sessionToken,
            sessionProof,
            employee,
            submittedFullName: needsFullName ? employee.full_name : undefined,
            submittedPosition: needsPosition ? employee.position : undefined,
            photo: captured,
            latitude: geo.latitude,
            longitude: geo.longitude,
            accuracy: geo.accuracy,
            cameraLabel: capturedCameraLabel,
          });
        } catch (captureErr) {
          if (aborted) return;
          setPhase('ready');
          setErrorMessage(
            captureErr instanceof Error
              ? captureErr.message
              : 'Gagal mengambil foto dari kamera live.'
          );
        }
      })();
    }, 1000);
  };

  const isCheckIn = actionType === 'check_in';

  return (
    <>
      <section className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <Label className="text-sm font-semibold text-zinc-950">
              Foto Live <span className="text-red-500">*</span>
            </Label>
            <p className="mt-0.5 text-xs text-zinc-600">
              Foto diambil otomatis saat Anda menekan tombol Kirim.
            </p>
          </div>
          {isCameraRequested && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={phase !== 'ready'}
              onClick={() => {
                setUserClosedCamera(true);
                setIsCameraRequested(false);
                stopCamera();
              }}
              className="h-8 border-zinc-200 px-2.5 text-xs text-zinc-600"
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
                className="mx-auto max-h-[260px] w-full rounded-lg border border-amber-200 bg-zinc-950 object-contain"
              />
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  onClick={() => void submitPayload(pendingRetry)}
                  disabled={phase === 'submitting'}
                  className="min-h-12 flex-1 bg-zinc-950 text-white hover:bg-zinc-800"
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
                    if (pendingRetry.photo.previewDataUrl.startsWith('blob:')) {
                      URL.revokeObjectURL(pendingRetry.photo.previewDataUrl);
                    }
                    setPendingRetry(null);
                    setErrorMessage(null);
                    setUserClosedCamera(false);
                    setIsCameraRequested(true);
                  }}
                  className="min-h-12"
                >
                  Ambil Ulang
                </Button>
              </div>
            </div>
          ) : !isCameraRequested ? (
            <div className="relative flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 text-center text-zinc-700">
              <span className="pointer-events-none absolute top-3 left-3 h-5 w-5 rounded-tl-md border-t-2 border-l-2 border-zinc-300" />
              <span className="pointer-events-none absolute top-3 right-3 h-5 w-5 rounded-tr-md border-t-2 border-r-2 border-zinc-300" />
              <span className="pointer-events-none absolute bottom-3 left-3 h-5 w-5 rounded-bl-md border-b-2 border-l-2 border-zinc-300" />
              <span className="pointer-events-none absolute right-3 bottom-3 h-5 w-5 rounded-br-md border-r-2 border-b-2 border-zinc-300" />

              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-xs ring-1 ring-zinc-200">
                <Camera className="h-6 w-6 text-zinc-700" />
              </div>
              <p className="max-w-xs text-xs text-zinc-500">
                {effectiveBlockReason
                  ? effectiveBlockReason
                  : 'Nyalakan kamera untuk mengambil foto live.'}
              </p>
              <Button
                type="button"
                disabled={Boolean(effectiveBlockReason)}
                onClick={() => {
                  setErrorMessage(null);
                  setUserClosedCamera(false);
                  setIsCameraRequested(true);
                }}
                className="min-h-11 bg-zinc-950 px-5 text-sm font-semibold text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Camera className="mr-2 h-4 w-4" />
                {effectiveBlockReason ? 'Kamera Terkunci' : 'Buka Kamera'}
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

              <div className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Live
              </div>
            </div>
          )}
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

      {!pendingRetry &&
        !(
          isCameraRequested &&
          (cameraState === 'permission_denied' ||
            cameraState === 'not_found' ||
            cameraState === 'busy_or_unreadable' ||
            cameraState === 'unsupported')
        ) && (
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-zinc-200/80 bg-white/95 px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:static sm:mx-0 sm:rounded-2xl sm:border sm:p-4 sm:shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          {missingRequirementMessage && (
            <p className="mb-2 text-center text-xs text-zinc-600">
              {missingRequirementMessage}
            </p>
          )}
          <Button
            type="button"
            disabled={!canPressSubmit && !isOnlyIdentityMissing}
            aria-disabled={!canPressSubmit || undefined}
            onClick={() => void handleStartCapture()}
            className={`min-h-12 w-full text-base font-semibold text-white shadow-xs aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${
              isCheckIn
                ? 'bg-zinc-950 hover:bg-zinc-800'
                : 'bg-emerald-700 hover:bg-emerald-800'
            }`}
          >
            {phase === 'counting' ? (
              <>
                <span className="mr-2 h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />
                Mengambil Foto ({countdown ?? 1}s)...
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
