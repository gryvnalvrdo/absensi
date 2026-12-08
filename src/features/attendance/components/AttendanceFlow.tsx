'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  LogIn,
  LogOut,
  Search,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { InAppBrowserBanner } from '@/components/shared/InAppBrowserBanner';
import { LiveClock } from '@/components/shared/LiveClock';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Input } from '@/components/ui/input';
import { AttendanceSuccessCard } from '@/features/attendance/components/AttendanceSuccessCard';
import { CameraAutoCapture } from '@/features/attendance/components/CameraAutoCapture';
import { GpsStatusBanner } from '@/features/attendance/components/GpsStatusBanner';
import { WebPushBanner } from '@/features/attendance/components/WebPushBanner';
import { useDeviceHash } from '@/features/attendance/hooks/useDeviceHash';
import { useGeolocation } from '@/features/attendance/hooks/useGeolocation';
import {
  evaluateCheckInLateness,
  getScheduleWindowSnapshot,
} from '@/lib/attendance/scheduleWindow';
import { LAST_IDENTITY_STORAGE_KEY } from '@/lib/constants';
import { formatTimeId, getTimezoneShortLabel } from '@/lib/date/timeHelper';
import {
  detectBrowserIndonesianTimezone,
  resolveIndonesianTimezone,
} from '@/lib/date/timezoneHelper';
import { evaluateGeofence } from '@/lib/geo/geofence';
import type {
  ApiResponse,
  AttendanceActionType,
  AttendanceStatusResponse,
  AttendanceSubmitResult,
  EmployeePublic,
  PublicOfficeSettings,
} from '@/types/attendance';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function AttendanceFlow() {
  const [settings, setSettings] = useState<PublicOfficeSettings | null>(null);
  const [employees, setEmployees] = useState<EmployeePublic[]>([]);
  const [serverNow, setServerNow] = useState<string | null>(null);
  const [liveClockMs, setLiveClockMs] = useState<number | null>(null);
  const [browserTimezone, setBrowserTimezone] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [initialError, setInitialError] = useState<string | null>(null);

  const [selectedEmployee, setSelectedEmployee] =
    useState<EmployeePublic | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerExpanded, setPickerExpanded] = useState(false);
  const [actionType, setActionType] = useState<AttendanceActionType>('check_in');

  const [statusData, setStatusData] = useState<AttendanceStatusResponse | null>(
    null
  );
  const [statusLoading, setStatusLoading] = useState(false);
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

  const activeEmployee = statusData?.employee ?? selectedEmployee;

  const geofenceResult = useMemo(() => {
    if (
      geo.state !== 'ready' ||
      geo.latitude === null ||
      geo.longitude === null ||
      !settings?.geofencePolicy
    ) {
      return null;
    }
    return evaluateGeofence({
      latitude: geo.latitude,
      longitude: geo.longitude,
      gpsAccuracy: geo.accuracy,
      policy: settings.geofencePolicy,
      isExempt: Boolean(activeEmployee?.geofence_exempt),
    });
  }, [activeEmployee, geo, settings]);

  const fetchStatusByEmployee = useCallback(
    async (
      emp: EmployeePublic,
      tzValue: string,
      deviceHashValue?: string
    ) => {
      const requestId = ++statusSeqRef.current;
      setStatusLoading(true);
      try {
        const params = new URLSearchParams({
          employeeId: emp.id,
          tz: tzValue,
        });
        if (deviceHashValue && deviceHashValue.trim().length >= 12) {
          params.set('deviceHash', deviceHashValue.trim());
        }

        const res = await fetch(`/api/attendance/status?${params.toString()}`, {
          cache: 'no-store',
        });
        const json = (await res.json()) as ApiResponse<AttendanceStatusResponse>;
        if (requestId !== statusSeqRef.current) {
          return;
        }
        if (!res.ok || !json.success || !json.data) {
          setStatusData(null);
          return;
        }

        setStatusData(json.data);
        setSettings((prev) => ({
          ...json.data!.settings,
          vapidPublicKey: prev?.vapidPublicKey ?? null,
        }));
        setServerNow(json.data.serverNow);

        if (json.data.employee) {
          setSelectedEmployee(json.data.employee);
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
        // Abaikan error sementara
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
          employees: EmployeePublic[];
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
        const activeList = json.data.employees ?? [];
        setEmployees(activeList);
        setSettings(json.data.settings);
        setServerNow(json.data.serverNow);

        const rawSaved = window.localStorage.getItem(LAST_IDENTITY_STORAGE_KEY);
        if (rawSaved) {
          try {
            const parsed = JSON.parse(rawSaved) as {
              employeeId?: string;
              fullName?: string;
            };
            let matched: EmployeePublic | undefined;
            if (parsed.employeeId) {
              matched = activeList.find((e) => e.id === parsed.employeeId);
            }
            if (!matched && parsed.fullName) {
              const target = parsed.fullName.trim().toLowerCase();
              matched = activeList.find(
                (e) => e.full_name.trim().toLowerCase() === target
              );
            }
            if (matched) {
              setSelectedEmployee(matched);
            } else {
              window.localStorage.removeItem(LAST_IDENTITY_STORAGE_KEY);
            }
          } catch {
            // Abaikan JSON rusak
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
    if (justSubmitted || !selectedEmployee) return;
    const timer = window.setTimeout(() => {
      void fetchStatusByEmployee(selectedEmployee, activeTimezone, deviceHash);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [
    activeTimezone,
    deviceHash,
    fetchStatusByEmployee,
    justSubmitted,
    selectedEmployee,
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
    if (typeof window === 'undefined' || !selectedEmployee) return;
    window.localStorage.setItem(
      LAST_IDENTITY_STORAGE_KEY,
      JSON.stringify({
        employeeId: selectedEmployee.id,
        fullName: selectedEmployee.full_name,
        position: selectedEmployee.position,
      })
    );
  }, [selectedEmployee]);

  const filteredEmployees = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (emp) =>
        emp.full_name.toLowerCase().includes(q) ||
        emp.position.toLowerCase().includes(q)
    );
  }, [employees, pickerSearch]);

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

  const isPastLateCutoff = useMemo(() => {
    if (liveClockMs === null || !schedulePolicy?.enforceSchedule) return false;
    return evaluateCheckInLateness(
      new Date(liveClockMs),
      activeTimezone,
      schedulePolicy.lateAfterTime
    ).isLate;
  }, [activeTimezone, liveClockMs, schedulePolicy]);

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

  const handleSelectEmployee = (emp: EmployeePublic) => {
    statusSeqRef.current += 1;
    setSelectedEmployee(emp);
    setPickerSearch('');
    setPickerExpanded(false);
    setStatusData(null);
    setJustSubmitted(null);
    setActionType('check_in');
  };

  const handleResetIdentity = () => {
    statusSeqRef.current += 1;
    setStatusLoading(false);
    setSelectedEmployee(null);
    setPickerSearch('');
    setPickerExpanded(true);
    setStatusData(null);
    setJustSubmitted(null);
    setActionType('check_in');
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(LAST_IDENTITY_STORAGE_KEY);
    }
  };

  const activeTzShort = getTimezoneShortLabel(activeTimezone);

  return (
    <div className="flex min-h-screen flex-col bg-[#F9FAFB]">
      <InAppBrowserBanner />

      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand-logo.png"
              alt="Logo Absensi"
              className="h-7 w-7 shrink-0 object-contain"
            />
            <h1 className="truncate text-sm font-bold tracking-tight text-zinc-950">
              {headerTitle}
            </h1>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-semibold text-zinc-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {activeTzShort}
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 space-y-3.5 px-4 pt-4 pb-8">
        {/* Hero Clock Card */}
        <section className="space-y-3.5 rounded-2xl border border-zinc-200/80 bg-white px-4 py-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <LiveClock
            serverNowIso={serverNow}
            timezone={activeTimezone}
            variant="hero"
          />

          {schedulePolicy && schedulePolicy.enforceSchedule && (
            <div className="flex flex-wrap items-center justify-center gap-2 border-t border-zinc-100 pt-3">
              {schedulePolicy.lockCheckInWindow ? (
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
                  Masuk {schedulePolicy.checkInStartTime}–
                  {schedulePolicy.checkInEndTime}
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                    isPastLateCutoff
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isPastLateCutoff ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                  />
                  {isPastLateCutoff
                    ? `Lewat ${schedulePolicy.lateAfterTime} (Terlambat)`
                    : `Tepat waktu ≤ ${schedulePolicy.lateAfterTime}`}
                </span>
              )}

              {schedulePolicy.lockCheckOutBeforeStart && (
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
                  Pulang ≥ {schedulePolicy.checkOutStartTime}
                </span>
              )}
            </div>
          )}
        </section>

        {!initialLoading && !initialError && (
          <WebPushBanner
            vapidPublicKey={settings?.vapidPublicKey}
            employeeId={activeEmployee?.id}
            employeeName={activeEmployee?.full_name}
          />
        )}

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
              const target = activeEmployee;
              setJustSubmitted(null);
              setActionType('check_out');
              if (target) {
                void fetchStatusByEmployee(target, activeTimezone, deviceHash);
              }
            }}
            onStartCheckIn={() => {
              const target = activeEmployee;
              setJustSubmitted(null);
              setActionType('check_in');
              if (target) {
                void fetchStatusByEmployee(target, activeTimezone, deviceHash);
              }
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
            <GpsStatusBanner geo={geo} geofenceResult={geofenceResult} />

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

              {/* Whitelist Employee Picker */}
              {activeEmployee && !pickerExpanded ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-950 text-xs font-bold text-white">
                      {getInitials(activeEmployee.full_name)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-zinc-950">
                          {activeEmployee.full_name}
                        </p>
                        <UserCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      </div>
                      <p className="truncate text-xs text-zinc-500">
                        {activeEmployee.position}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPickerExpanded(true)}
                    className="shrink-0 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
                  >
                    Ganti
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-700">
                      Pilih Nama Karyawan
                    </span>
                    {activeEmployee && (
                      <button
                        type="button"
                        onClick={() => setPickerExpanded(false)}
                        className="text-xs font-medium text-zinc-500 hover:text-zinc-900"
                      >
                        Batal
                      </button>
                    )}
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                    <Input
                      id="input-employee-search"
                      type="search"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Cari nama Anda..."
                      className="h-10 border-zinc-200 bg-zinc-50/70 pl-9 text-sm focus:bg-white"
                    />
                  </div>

                  <div className="max-h-56 divide-y divide-zinc-100 overflow-y-auto rounded-xl border border-zinc-200/80 bg-white">
                    {filteredEmployees.length === 0 ? (
                      <p className="px-3 py-5 text-center text-xs text-zinc-500">
                        Nama tidak ditemukan dalam daftar aktif.
                      </p>
                    ) : (
                      filteredEmployees.map((emp) => {
                        const isSelected = activeEmployee?.id === emp.id;
                        return (
                          <button
                            key={emp.id}
                            type="button"
                            onClick={() => handleSelectEmployee(emp)}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors ${
                              isSelected
                                ? 'bg-zinc-950 text-white'
                                : 'hover:bg-zinc-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <p
                                className={`truncate text-sm font-semibold ${
                                  isSelected ? 'text-white' : 'text-zinc-900'
                                }`}
                              >
                                {emp.full_name}
                              </p>
                              <p
                                className={`truncate text-[11px] ${
                                  isSelected ? 'text-zinc-300' : 'text-zinc-500'
                                }`}
                              >
                                {emp.position}
                              </p>
                            </div>
                            <ChevronRight
                              className={`h-4 w-4 shrink-0 ${
                                isSelected ? 'text-white' : 'text-zinc-400'
                              }`}
                            />
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {statusLoading && activeEmployee && (
                <p className="text-xs text-zinc-400">Memeriksa status...</p>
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
              employeeId={activeEmployee?.id}
              fullName={activeEmployee?.full_name ?? ''}
              position={activeEmployee?.position ?? ''}
              actionType={effectiveActionType}
              geo={geo}
              geofenceResult={geofenceResult}
              deviceHash={deviceHash}
              timezone={activeTimezone}
              statusBlockReason={activeBlockReason}
              onSuccess={(result, previewDataUrl) => {
                setJustSubmitted({ result, previewDataUrl });
              }}
              onMissingField={() => {
                setPickerExpanded(true);
                document.getElementById('input-employee-search')?.focus();
              }}
              onConflictRefresh={() => {
                if (activeEmployee) {
                  void fetchStatusByEmployee(
                    activeEmployee,
                    activeTimezone,
                    deviceHash
                  );
                }
              }}
            />
          </>
        )}
      </main>
    </div>
  );
}
