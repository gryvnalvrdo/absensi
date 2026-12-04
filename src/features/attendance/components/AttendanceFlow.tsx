'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  ShieldAlert,
} from 'lucide-react';
import { InAppBrowserBanner } from '@/components/shared/InAppBrowserBanner';
import { LiveClock } from '@/components/shared/LiveClock';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AttendanceSuccessCard } from '@/features/attendance/components/AttendanceSuccessCard';
import { CameraAutoCapture } from '@/features/attendance/components/CameraAutoCapture';
import { GpsStatusBanner } from '@/features/attendance/components/GpsStatusBanner';
import { useDeviceHash } from '@/features/attendance/hooks/useDeviceHash';
import { useGeolocation } from '@/features/attendance/hooks/useGeolocation';
import { getScheduleWindowSnapshot } from '@/lib/attendance/scheduleWindow';
import { LAST_IDENTITY_STORAGE_KEY } from '@/lib/constants';
import { formatTimeId, getTimezoneShortLabel } from '@/lib/date/timeHelper';
import {
  detectBrowserIndonesianTimezone,
  resolveIndonesianTimezone,
} from '@/lib/date/timezoneHelper';
import type {
  ApiResponse,
  AttendanceActionType,
  AttendanceStatusResponse,
  AttendanceSubmitResult,
  PublicOfficeSettings,
} from '@/types/attendance';

export function AttendanceFlow() {
  const [settings, setSettings] = useState<PublicOfficeSettings | null>(null);
  const [serverNow, setServerNow] = useState<string | null>(null);
  const [liveClockMs, setLiveClockMs] = useState<number | null>(null);
  const [browserTimezone, setBrowserTimezone] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [initialError, setInitialError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [position, setPosition] = useState('');
  const [identityRestored, setIdentityRestored] = useState(false);
  const [invalidField, setInvalidField] = useState<
    'fullName' | 'position' | null
  >(null);
  const [actionType, setActionType] = useState<AttendanceActionType>('check_in');

  const [statusData, setStatusData] = useState<AttendanceStatusResponse | null>(
    null
  );
  const [statusLoading, setStatusLoading] = useState(false);
  // Nomor urut lookup status; respons lama (nama sebelumnya / sebelum reset
  // identitas) diabaikan agar tidak mengembalikan data orang lain.
  const statusSeqRef = useRef(0);

  const [justSubmitted, setJustSubmitted] = useState<{
    result: AttendanceSubmitResult;
    previewDataUrl: string;
  } | null>(null);

  const deviceHash = useDeviceHash();

  const isCompleted =
    !justSubmitted &&
    statusData !== null &&
    statusData.phase === 'completed';

  const schedulePolicy = settings?.schedulePolicy;
  const fallbackTzForSchedule =
    statusData?.effectiveTimezone ??
    browserTimezone ??
    settings?.timezone ??
    'Asia/Makassar';
  const liveSchedule =
    liveClockMs !== null
      ? getScheduleWindowSnapshot(
          new Date(liveClockMs),
          fallbackTzForSchedule,
          schedulePolicy
        )
      : null;
  const effectiveSchedule = statusData?.schedule ?? liveSchedule;

  const isWaitingForCheckOut =
    !justSubmitted &&
    statusData?.completionStatus === 'check_in_only' &&
    Boolean(statusData.todayLog) &&
    Boolean(statusData.employee) &&
    Boolean(effectiveSchedule && !effectiveSchedule.checkOutOpen);

  const geo = useGeolocation(
    !initialLoading &&
      !initialError &&
      !justSubmitted &&
      !isCompleted &&
      !isWaitingForCheckOut
  );

  const activeTimezone = resolveIndonesianTimezone({
    latitude: geo.latitude,
    longitude: geo.longitude,
    clientTimezone: browserTimezone,
    fallbackTimezone: settings?.timezone,
  });

  // Koordinat GPS sengaja tidak dikirim: zona waktu sudah dihitung dari
  // koordinat di sisi klien (tz), dan URL GET bisa tercatat di log server.
  const fetchStatusByName = useCallback(
    async (nameValue: string, tzValue: string, deviceHashValue?: string) => {
      const cleanName = nameValue.trim().replace(/\s+/g, ' ');
      if (cleanName.length < 2) {
        setStatusData(null);
        return;
      }

      const requestId = ++statusSeqRef.current;
      setStatusLoading(true);
      try {
        const params = new URLSearchParams({
          fullName: cleanName,
          tz: tzValue,
        });
        if (deviceHashValue && deviceHashValue.trim().length >= 12) {
          params.set('deviceHash', deviceHashValue.trim());
        }

        const res = await fetch(
          `/api/attendance/status?${params.toString()}`,
          { cache: 'no-store' }
        );
        const json = (await res.json()) as ApiResponse<AttendanceStatusResponse>;
        if (requestId !== statusSeqRef.current) {
          return;
        }
        if (!res.ok || !json.success || !json.data) {
          setStatusData(null);
          return;
        }

        setStatusData(json.data);
        setSettings(json.data.settings);
        setServerNow(json.data.serverNow);

        if (json.data.employee && json.data.employee.position) {
          setPosition((prev) =>
            prev.trim().length === 0 ? json.data!.employee!.position : prev
          );
        }

        if (json.data.completionStatus === 'check_in_only') {
          setActionType('check_out');
        } else if (
          json.data.completionStatus === 'check_out_only' ||
          json.data.completionStatus === 'absent'
        ) {
          setActionType('check_in');
        }
      } catch {
        // Abaikan error sementara saat mengetik
      } finally {
        if (requestId === statusSeqRef.current) {
          setStatusLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;

    async function loadInitial() {
      setInitialLoading(true);
      setInitialError(null);

      const detectedTz = detectBrowserIndonesianTimezone('Asia/Makassar');
      if (!cancelled) {
        setBrowserTimezone(detectedTz);
      }

      try {
        const res = await fetch('/api/employees/public', {
          cache: 'no-store',
        });
        const json = (await res.json()) as ApiResponse<{
          settings: PublicOfficeSettings;
          serverNow: string;
        }>;

        if (!res.ok || !json.success || !json.data) {
          if (!cancelled) {
            setInitialError(
              json.error ?? 'Gagal memuat pengaturan absensi dari server.'
            );
          }
          return;
        }

        if (cancelled) return;
        setSettings(json.data.settings);
        setServerNow(json.data.serverNow);

        const rawSaved = window.localStorage.getItem(LAST_IDENTITY_STORAGE_KEY);
        if (rawSaved) {
          try {
            const parsed = JSON.parse(rawSaved) as {
              fullName?: string;
              position?: string;
            };
            if (typeof parsed.fullName === 'string' && parsed.fullName.trim()) {
              setFullName(parsed.fullName);
              setIdentityRestored(true);
            }
            if (typeof parsed.position === 'string' && parsed.position.trim()) {
              setPosition(parsed.position);
            }
          } catch {
            // Abaikan data tersimpan yang rusak
          }
        }
      } catch {
        if (!cancelled) {
          setInitialError(
            'Gagal terhubung ke server. Pastikan koneksi internet aktif.'
          );
        }
      } finally {
        if (!cancelled) {
          setInitialLoading(false);
        }
      }
    }

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (justSubmitted) return;
    const cleanName = fullName.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) {
      return;
    }

    const timer = window.setTimeout(() => {
      void fetchStatusByName(cleanName, activeTimezone, deviceHash);
    }, 450);

    return () => window.clearTimeout(timer);
  }, [
    activeTimezone,
    deviceHash,
    fetchStatusByName,
    fullName,
    justSubmitted,
  ]);

  useEffect(() => {
    if (!serverNow) return;
    const baseMs = new Date(serverNow).getTime();
    if (!Number.isFinite(baseMs)) return;
    const syncedAtMs = Date.now();
    const updateTick = () => {
      setLiveClockMs(baseMs + (Date.now() - syncedAtMs));
    };
    updateTick();
    const interval = window.setInterval(updateTick, 15_000);
    return () => window.clearInterval(interval);
  }, [serverNow]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const cleanName = fullName.trim();
    const cleanPos = position.trim();
    if (cleanName || cleanPos) {
      window.localStorage.setItem(
        LAST_IDENTITY_STORAGE_KEY,
        JSON.stringify({ fullName, position })
      );
    }
  }, [fullName, position]);

  const headerTitle =
    settings?.office_name && settings.office_name !== 'Lokasi Utama'
      ? settings.office_name
      : 'Absensi Karyawan';

  const isCheckInLocked = statusData?.completionStatus === 'check_in_only';
  const isCheckOutLocked = statusData?.completionStatus === 'check_out_only';
  const effectiveActionType: AttendanceActionType = isCheckInLocked
    ? 'check_out'
    : isCheckOutLocked
      ? 'check_in'
      : actionType;

  const activeScheduleForTz =
    liveClockMs !== null
      ? getScheduleWindowSnapshot(
          new Date(liveClockMs),
          activeTimezone,
          schedulePolicy
        )
      : effectiveSchedule;

  const scheduleClosedReason =
    activeScheduleForTz
      ? effectiveActionType === 'check_in' && !activeScheduleForTz.checkInOpen
        ? activeScheduleForTz.checkInReason
        : effectiveActionType === 'check_out' &&
            !activeScheduleForTz.checkOutOpen
          ? activeScheduleForTz.checkOutReason
          : null
      : null;

  const isSecurityOrDeviceBlock = Boolean(
    statusData &&
      !statusData.canSubmit &&
      statusData.blockReason &&
      statusData.blockReason !== statusData.schedule.checkInReason &&
      statusData.blockReason !== statusData.schedule.checkOutReason
  );

  const activeBlockReason = isSecurityOrDeviceBlock
    ? statusData?.blockReason ?? null
    : scheduleClosedReason ??
      (statusData && !statusData.canSubmit ? statusData.blockReason : null);

  const handleResetIdentity = () => {
    statusSeqRef.current += 1;
    setStatusLoading(false);
    setFullName('');
    setPosition('');
    setIdentityRestored(false);
    setInvalidField(null);
    setStatusData(null);
    setJustSubmitted(null);
    setActionType('check_in');
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(LAST_IDENTITY_STORAGE_KEY);
    }
  };

  const handleMissingField = (field: 'fullName' | 'position') => {
    setInvalidField(field);
    document
      .getElementById(field === 'fullName' ? 'input-fullname' : 'input-position')
      ?.focus();
  };

  const activeTzShort = getTimezoneShortLabel(activeTimezone);

  return (
    <div className="flex min-h-screen flex-col bg-[#F9FAFB]">
      <InAppBrowserBanner />

      {/* Slim, airy modern top navigation bar */}
      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand-logo.png"
              alt="Logo Absensi"
              className="h-7 w-7 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold tracking-tight text-zinc-950">
                {headerTitle}
              </h1>
            </div>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-semibold text-zinc-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {activeTzShort}
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 space-y-3.5 px-4 pt-4 pb-8">
        {/* Clean White Hero Clock & Schedule Card */}
        <section className="space-y-3.5 rounded-2xl border border-zinc-200/80 bg-white px-4 py-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <LiveClock
            serverNowIso={serverNow}
            timezone={activeTimezone}
            variant="hero"
          />
          <div className="flex flex-wrap items-center justify-center gap-2 border-t border-zinc-100 pt-3">
            {schedulePolicy && !schedulePolicy.enforceSchedule ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-800">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                Jadwal Fleksibel (Aktif 24 Jam)
              </span>
            ) : (
              <>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                    effectiveSchedule?.checkInOpen
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-500'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      effectiveSchedule?.checkInOpen
                        ? 'animate-pulse bg-emerald-500'
                        : 'bg-zinc-400'
                    }`}
                  />
                  Masuk{' '}
                  {schedulePolicy
                    ? `${schedulePolicy.checkInStartTime}–${schedulePolicy.checkInEndTime}`
                    : '08:30–09:00'}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                    effectiveSchedule?.checkOutOpen
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-500'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      effectiveSchedule?.checkOutOpen
                        ? 'animate-pulse bg-emerald-500'
                        : 'bg-zinc-400'
                    }`}
                  />
                  Pulang ≥{' '}
                  {schedulePolicy?.checkOutStartTime ?? '17:00'}
                </span>
              </>
            )}
          </div>
        </section>

        {initialLoading ? (
          <div className="rounded-2xl border border-zinc-200/80 bg-white p-8 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            <LoadingSpinner label="Menyiapkan halaman absensi..." />
          </div>
        ) : initialError ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 shadow-xs">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">Sistem Belum Siap</p>
                <p className="mt-1 text-xs leading-relaxed text-amber-900">
                  {initialError}
                </p>
              </div>
            </div>
          </div>
        ) : justSubmitted ? (
          <AttendanceSuccessCard
            employee={justSubmitted.result.employee}
            log={justSubmitted.result.log}
            timezone={justSubmitted.result.timezone}
            workDurationMinutes={justSubmitted.result.workDurationMinutes}
            locationName={justSubmitted.result.locationName}
            dmsCoords={justSubmitted.result.dmsCoords}
            previewDataUrl={justSubmitted.previewDataUrl}
            justSubmittedAction={justSubmitted.result.actionType}
            checkOutOpen={activeScheduleForTz?.checkOutOpen ?? false}
            checkOutWaitText={
              activeScheduleForTz?.checkOutWaitText ??
              liveSchedule?.checkOutWaitText ??
              null
            }
            checkOutStartTime={schedulePolicy?.checkOutStartTime ?? '17:00'}
            onStartCheckOut={() => {
              const targetName = justSubmitted.result.employee.full_name;
              setJustSubmitted(null);
              setActionType('check_out');
              void fetchStatusByName(targetName, activeTimezone, deviceHash);
            }}
            onStartCheckIn={() => {
              const targetName = justSubmitted.result.employee.full_name;
              setJustSubmitted(null);
              setActionType('check_in');
              void fetchStatusByName(targetName, activeTimezone, deviceHash);
            }}
          />
        ) : (isCompleted || isWaitingForCheckOut) &&
          statusData?.todayLog &&
          statusData.employee ? (
          <AttendanceSuccessCard
            employee={statusData.employee}
            log={statusData.todayLog}
            timezone={statusData.effectiveTimezone}
            workDurationMinutes={statusData.workDurationMinutes}
            checkOutOpen={activeScheduleForTz?.checkOutOpen ?? false}
            checkOutWaitText={
              activeScheduleForTz?.checkOutWaitText ??
              liveSchedule?.checkOutWaitText ??
              null
            }
            checkOutStartTime={schedulePolicy?.checkOutStartTime ?? '17:00'}
            onResetIdentity={handleResetIdentity}
          />
        ) : (
          <>
            <GpsStatusBanner geo={geo} />

            <section className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-100 p-1">
                <button
                  type="button"
                  disabled={isCheckInLocked}
                  onClick={() => setActionType('check_in')}
                  className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-all ${
                    isCheckInLocked
                      ? 'cursor-not-allowed text-zinc-400 opacity-70'
                      : effectiveActionType === 'check_in'
                        ? 'bg-zinc-950 text-white shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  <LogIn className="h-4 w-4" />
                  {isCheckInLocked ? 'Masuk ✓' : 'Absen Masuk'}
                </button>
                <button
                  type="button"
                  disabled={isCheckOutLocked}
                  onClick={() => setActionType('check_out')}
                  className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-all ${
                    isCheckOutLocked
                      ? 'cursor-not-allowed text-zinc-400 opacity-70'
                      : effectiveActionType === 'check_out'
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  <LogOut className="h-4 w-4" />
                  {isCheckOutLocked ? 'Pulang ✓' : 'Absen Pulang'}
                </button>
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="input-fullname"
                    className="text-xs font-semibold text-zinc-700"
                  >
                    Nama Lengkap <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="input-fullname"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    aria-invalid={invalidField === 'fullName' || undefined}
                    onChange={(e) => {
                      const nextValue = e.target.value;
                      // Nama berubah: respons lookup untuk nama lama diabaikan.
                      statusSeqRef.current += 1;
                      setFullName(nextValue);
                      setIdentityRestored(false);
                      if (invalidField === 'fullName') setInvalidField(null);
                      if (nextValue.trim().replace(/\s+/g, ' ').length < 2) {
                        setStatusData(null);
                        setStatusLoading(false);
                      }
                    }}
                    placeholder="Masukkan nama lengkap"
                    className="h-11 border-zinc-200 bg-zinc-50/70 text-base focus:bg-white"
                    required
                  />
                  {identityRestored && fullName.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        handleResetIdentity();
                        document.getElementById('input-fullname')?.focus();
                      }}
                      className="min-h-11 text-xs font-medium text-zinc-600 underline underline-offset-2 hover:text-zinc-950"
                    >
                      Bukan Anda? Ganti nama
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="input-position"
                    className="text-xs font-semibold text-zinc-700"
                  >
                    Jabatan / Divisi <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="input-position"
                    type="text"
                    value={position}
                    aria-invalid={invalidField === 'position' || undefined}
                    onChange={(e) => {
                      setPosition(e.target.value);
                      if (invalidField === 'position') setInvalidField(null);
                    }}
                    placeholder="Masukkan jabatan"
                    className="h-11 border-zinc-200 bg-zinc-50/70 text-base focus:bg-white"
                    required
                  />
                </div>
              </div>

              {statusLoading && fullName.trim().length >= 2 && (
                <p className="text-xs text-zinc-400">Memeriksa...</p>
              )}

              {!statusLoading &&
                statusData?.completionStatus === 'check_in_only' &&
                statusData.todayLog && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span>
                      Sudah absen masuk pukul{' '}
                      <strong className="tabular-nums">
                        {formatTimeId(
                          statusData.todayLog.check_in_at,
                          statusData.todayLog.check_in_timezone ??
                            statusData.effectiveTimezone
                        )}
                      </strong>
                    </span>
                  </div>
                )}

              {!statusLoading &&
                statusData?.completionStatus === 'check_out_only' &&
                statusData.todayLog &&
                statusData.todayLog.check_out_at && (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    <Clock className="h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      Absen pulang tercatat pukul{' '}
                      <strong className="tabular-nums">
                        {formatTimeId(
                          statusData.todayLog.check_out_at,
                          statusData.todayLog.check_out_timezone ??
                            statusData.effectiveTimezone
                        )}
                      </strong>{' '}
                      (belum ada absen masuk).
                    </span>
                  </div>
                )}

              {!statusLoading && activeBlockReason && (
                <div
                  role="alert"
                  className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
                    isSecurityOrDeviceBlock
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : 'border-amber-200 bg-amber-50/80 text-amber-950'
                  }`}
                >
                  {isSecurityOrDeviceBlock ? (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  ) : (
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  )}
                  <span>{activeBlockReason}</span>
                </div>
              )}
            </section>

            <CameraAutoCapture
              fullName={fullName}
              position={position}
              actionType={effectiveActionType}
              geo={geo}
              deviceHash={deviceHash}
              timezone={activeTimezone}
              statusBlockReason={activeBlockReason}
              onSuccess={(result, previewDataUrl) => {
                setJustSubmitted({ result, previewDataUrl });
              }}
              onMissingField={handleMissingField}
              onConflictRefresh={() =>
                void fetchStatusByName(fullName, activeTimezone, deviceHash)
              }
            />
          </>
        )}
      </main>
    </div>
  );
}
