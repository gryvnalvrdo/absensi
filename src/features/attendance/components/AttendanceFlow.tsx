'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  LogIn,
  LogOut,
  Search,
  ShieldAlert,
  Smartphone,
  UserCheck,
} from 'lucide-react';
import { InAppBrowserBanner } from '@/components/shared/InAppBrowserBanner';
import { LiveClock } from '@/components/shared/LiveClock';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AttendanceSuccessCard } from '@/features/attendance/components/AttendanceSuccessCard';
import { CameraAutoCapture } from '@/features/attendance/components/CameraAutoCapture';
import { EmployeeConfirmCard } from '@/features/attendance/components/EmployeeConfirmCard';
import { GpsStatusBanner } from '@/features/attendance/components/GpsStatusBanner';
import { MyHistoryModal } from '@/features/attendance/components/MyHistoryModal';
import { PwaInstallBanner } from '@/features/attendance/components/PwaInstallBanner';
import { WebPushBanner } from '@/features/attendance/components/WebPushBanner';
import { useDeviceHash } from '@/features/attendance/hooks/useDeviceHash';
import { useGeolocation } from '@/features/attendance/hooks/useGeolocation';
import {
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
  validateCompleteFullNameInput,
  validateEmployeePositionInput,
} from '@/lib/attendance/personName';
import {
  evaluateCheckInLateness,
  getScheduleWindowSnapshot,
  resolveAutomaticActionType,
} from '@/lib/attendance/scheduleWindow';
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
  EmployeePublic,
  LocationVerificationResult,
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
  const [serverNow, setServerNow] = useState<string | null>(null);
  const [liveClockMs, setLiveClockMs] = useState<number | null>(null);
  const [browserTimezone, setBrowserTimezone] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [initialError, setInitialError] = useState<string | null>(null);
  const [initialAttempt, setInitialAttempt] = useState(0);

  const [selectedEmployee, setSelectedEmployee] =
    useState<EmployeePublic | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<EmployeePublic | null>(
    null
  );
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerExpanded, setPickerExpanded] = useState(false);
  const [searchResults, setSearchResults] = useState<EmployeePublic[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [customFullName, setCustomFullName] = useState('');
  const [customPosition, setCustomPosition] = useState('');
  const fullNameInputRef = useRef<HTMLInputElement | null>(null);
  const positionInputRef = useRef<HTMLInputElement | null>(null);

  const [locationVerification, setLocationVerification] =
    useState<LocationVerificationResult | null>(null);
  const [verifyingLocation, setVerifyingLocation] = useState(false);
  const [verifyLocationError, setVerifyLocationError] = useState<string | null>(
    null
  );
  const [verifyNonce, setVerifyNonce] = useState(0);
  const verifySeqRef = useRef(0);
  const lastVerifiedKeyRef = useRef('');

  const [statusData, setStatusData] = useState<AttendanceStatusResponse | null>(
    null
  );
  const [statusLoading, setStatusLoading] = useState(false);
  const [identifySettled, setIdentifySettled] = useState(false);
  const statusSeqRef = useRef(0);
  const lookupSeqRef = useRef(0);
  const identifyAttemptedRef = useRef(false);

  const [justSubmitted, setJustSubmitted] = useState<{
    result: AttendanceSubmitResult;
    previewDataUrl: string;
  } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const deviceHash = useDeviceHash();

  const isCompleted =
    !justSubmitted &&
    statusData !== null &&
    (statusData.phase === 'completed' ||
      statusData.completionStatus === 'check_out_only');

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

  const needsPositionInput = Boolean(
    activeEmployee &&
      (activeEmployee.needs_position ??
        isEmployeePositionUnset(activeEmployee.position))
  );
  const needsFullNameInput = Boolean(
    activeEmployee &&
      (activeEmployee.needs_full_name ??
        needsEmployeeFullNameInput(
          activeEmployee.full_name,
          activeEmployee.position
        ))
  );

  const fullNameCheck = useMemo(
    () =>
      needsFullNameInput ? validateCompleteFullNameInput(customFullName) : null,
    [customFullName, needsFullNameInput]
  );
  const positionCheck = useMemo(
    () =>
      needsPositionInput ? validateEmployeePositionInput(customPosition) : null,
    [customPosition, needsPositionInput]
  );

  const effectiveFullName = activeEmployee
    ? needsFullNameInput
      ? customFullName
      : activeEmployee.full_name
    : '';
  const effectivePosition = activeEmployee
    ? needsPositionInput
      ? customPosition
      : activeEmployee.position
    : '';

  const isExemptEmployee = Boolean(
    activeEmployee?.geofence_exempt || locationVerification?.exempt
  );
  const requiresRadiusGate =
    !isCompleted &&
    !isWaitingForCheckOut &&
    (settings?.enforceGeofence ?? true) &&
    !isExemptEmployee;
  const isInsideRadius =
    !requiresRadiusGate ||
    (geo.state === 'ready' && Boolean(locationVerification?.allowed));
  const showExemptOutsideLookup =
    !isInsideRadius &&
    geo.state === 'ready' &&
    Boolean(
      locationVerification &&
        !locationVerification.allowed &&
        locationVerification.hasExemptLookup
    ) &&
    !activeEmployee;

  const handleRefreshLocation = useCallback(() => {
    lastVerifiedKeyRef.current = '';
    setLocationVerification(null);
    setVerifyLocationError(null);
    setVerifyNonce((n) => n + 1);
    geo.refreshLocation();
  }, [geo]);

  useEffect(() => {
    if (geo.state === 'ready') return;
    lastVerifiedKeyRef.current = '';
    const timer = window.setTimeout(() => {
      setLocationVerification(null);
      setVerifyLocationError(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [geo.state]);

  useEffect(() => {
    if (
      initialLoading ||
      initialError ||
      justSubmitted ||
      isCompleted ||
      isWaitingForCheckOut ||
      geo.state !== 'ready' ||
      geo.latitude === null ||
      geo.longitude === null
    ) {
      return;
    }

    const cleanDeviceHash =
      deviceHash.trim().length >= 12 ? deviceHash.trim() : '';
    const key = `${geo.latitude.toFixed(6)},${geo.longitude.toFixed(6)},${Math.round(geo.accuracy ?? 0)},${cleanDeviceHash},${verifyNonce}`;
    if (lastVerifiedKeyRef.current === key) return;
    lastVerifiedKeyRef.current = key;

    const seq = ++verifySeqRef.current;
    setVerifyingLocation(true);
    setVerifyLocationError(null);

    void (async () => {
      try {
        const res = await fetch('/api/attendance/verify-location', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            latitude: geo.latitude,
            longitude: geo.longitude,
            gpsAccuracy: geo.accuracy ?? undefined,
            deviceHash: cleanDeviceHash || undefined,
          }),
        });
        const json =
          (await res.json()) as ApiResponse<LocationVerificationResult>;
        if (seq !== verifySeqRef.current) return;
        if (res.ok && json.success && json.data) {
          setLocationVerification(json.data);
          setVerifyLocationError(null);
        } else {
          setLocationVerification(null);
          setVerifyLocationError(
            json.error ?? 'Gagal memverifikasi lokasi kantor.'
          );
        }
      } catch {
        if (seq === verifySeqRef.current) {
          setVerifyLocationError(
            'Gagal terhubung ke server saat memverifikasi lokasi.'
          );
        }
      } finally {
        if (seq === verifySeqRef.current) {
          setVerifyingLocation(false);
        }
      }
    })();
  }, [
    deviceHash,
    geo.accuracy,
    geo.latitude,
    geo.longitude,
    geo.state,
    initialError,
    initialLoading,
    isCompleted,
    isWaitingForCheckOut,
    justSubmitted,
    verifyNonce,
  ]);

  // Perpanjang token lokasi otomatis sebelum kedaluwarsa saat masih di halaman
  useEffect(() => {
    if (
      !locationVerification?.allowed ||
      !locationVerification.expiresAt ||
      justSubmitted ||
      isCompleted ||
      isWaitingForCheckOut
    ) {
      return;
    }
    const expMs = new Date(locationVerification.expiresAt).getTime();
    if (!Number.isFinite(expMs)) return;
    const delay = Math.max(10_000, expMs - Date.now() - 15_000);
    const timer = window.setTimeout(() => {
      lastVerifiedKeyRef.current = '';
      setVerifyNonce((n) => n + 1);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [
    isCompleted,
    isWaitingForCheckOut,
    justSubmitted,
    locationVerification?.allowed,
    locationVerification?.expiresAt,
  ]);

  const fetchStatusByEmployee = useCallback(
    async (
      emp: EmployeePublic,
      tzValue: string,
      deviceHashValue?: string,
      locationTokenValue?: string | null
    ) => {
      const requestId = ++statusSeqRef.current;
      setStatusLoading(true);
      try {
        const params = new URLSearchParams({
          employeeId: emp.id,
          tz: tzValue,
        });
        const res = await fetch(`/api/attendance/status?${params.toString()}`, {
          cache: 'no-store',
          headers: {
            ...(deviceHashValue ? { 'X-Device-Hash': deviceHashValue } : {}),
            ...(locationTokenValue ? { 'X-Location-Proof': locationTokenValue } : {}),
          },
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
          const nextEmp = json.data.employee;
          setSelectedEmployee((prev) =>
            prev &&
            prev.id === nextEmp.id &&
            prev.full_name === nextEmp.full_name &&
            prev.position === nextEmp.position &&
            prev.geofence_exempt === nextEmp.geofence_exempt &&
            prev.needs_position === nextEmp.needs_position &&
            prev.needs_full_name === nextEmp.needs_full_name &&
            prev.bound_device === nextEmp.bound_device &&
            prev.bound_to_other_device === nextEmp.bound_to_other_device
              ? prev
              : nextEmp
          );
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
          boundEmployee: EmployeePublic | null;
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
        if (json.data.boundEmployee) {
          setSelectedEmployee(json.data.boundEmployee);
          setIdentifySettled(true);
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
  }, [initialAttempt]);

  useEffect(() => {
    if (initialLoading || initialError) return;
    if (selectedEmployee) {
      const timer = window.setTimeout(() => {
        setIdentifySettled(true);
      }, 0);
      return () => window.clearTimeout(timer);
    }
    if (deviceHash.trim().length < 12) {
      const fallbackTimer = window.setTimeout(() => {
        setIdentifySettled(true);
      }, 800);
      return () => window.clearTimeout(fallbackTimer);
    }
    if (identifyAttemptedRef.current) {
      return;
    }

    identifyAttemptedRef.current = true;
    let cancelled = false;

    void (async () => {
      try {
        const res = await fetch('/api/attendance/identify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceHash: deviceHash.trim() }),
        });
        const json = (await res.json()) as ApiResponse<{
          boundEmployee: EmployeePublic | null;
        }>;
        if (!cancelled && res.ok && json.success && json.data?.boundEmployee) {
          setSelectedEmployee(json.data.boundEmployee);
        }
      } catch {
        // Abaikan error sementara
      } finally {
        if (!cancelled) {
          setIdentifySettled(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [deviceHash, initialError, initialLoading, selectedEmployee]);

  useEffect(() => {
    if (justSubmitted || !selectedEmployee) return;
    if (
      !selectedEmployee.bound_device &&
      !selectedEmployee.geofence_exempt &&
      (settings?.enforceGeofence ?? true) &&
      !locationVerification?.locationToken
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      void fetchStatusByEmployee(
        selectedEmployee,
        activeTimezone,
        deviceHash,
        locationVerification?.locationToken
      );
    }, 150);
    return () => window.clearTimeout(timer);
  }, [
    activeTimezone,
    deviceHash,
    fetchStatusByEmployee,
    justSubmitted,
    locationVerification?.locationToken,
    selectedEmployee,
    settings?.enforceGeofence,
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
    const previewUrl = justSubmitted?.previewDataUrl;
    if (!previewUrl || !previewUrl.startsWith('blob:')) return;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [justSubmitted?.previewDataUrl]);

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

  // Pencarian nama berbasis server (min 3 huruf, di dalam radius atau khusus Bebas Lokasi)
  useEffect(() => {
    if (
      !(isInsideRadius || showExemptOutsideLookup) ||
      pendingConfirm ||
      (activeEmployee && !pickerExpanded)
    ) {
      return;
    }

    const q = pickerSearch.trim();
    if (q.length < 3) {
      lookupSeqRef.current += 1;
      return;
    }

    const seq = ++lookupSeqRef.current;

    const timer = window.setTimeout(() => {
      setSearchLoading(true);
      setSearchError(null);
      void (async () => {
        try {
          const res = await fetch('/api/attendance/lookup-employee', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query: q,
              locationToken: locationVerification?.locationToken ?? undefined,
              deviceHash:
                deviceHash.trim().length >= 12 ? deviceHash.trim() : undefined,
            }),
          });
          const json = (await res.json()) as ApiResponse<{
            employees: EmployeePublic[];
            deviceAlreadyBound: boolean;
          }>;
          if (seq !== lookupSeqRef.current) return;

          if (!res.ok || !json.success || !json.data) {
            setSearchResults([]);
            setSearchError(json.error ?? 'Gagal mencari nama karyawan.');
            return;
          }

          if (json.data.deviceAlreadyBound && json.data.employees[0]) {
            setSelectedEmployee(json.data.employees[0]);
            setPickerExpanded(false);
            setPickerSearch('');
            setSearchResults([]);
            setPendingConfirm(null);
            return;
          }

          setSearchResults(json.data.employees);
        } catch {
          if (seq === lookupSeqRef.current) {
            setSearchResults([]);
            setSearchError('Gagal terhubung ke server saat mencari nama.');
          }
        } finally {
          if (seq === lookupSeqRef.current) {
            setSearchLoading(false);
          }
        }
      })();
    }, 300);

    return () => window.clearTimeout(timer);
  }, [
    activeEmployee,
    deviceHash,
    isInsideRadius,
    locationVerification?.locationToken,
    pendingConfirm,
    pickerExpanded,
    pickerSearch,
    showExemptOutsideLookup,
  ]);

  const headerTitle =
    settings?.office_name && settings.office_name !== 'Lokasi Utama'
      ? settings.office_name
      : 'Absensi GMM';

  const isCheckInLocked = statusData?.completionStatus === 'check_in_only';
  const effectiveActionType: AttendanceActionType =
    statusData?.actionType ??
    resolveAutomaticActionType({
      completionStatus: statusData?.completionStatus ?? 'absent',
      now: liveClockMs !== null ? new Date(liveClockMs) : new Date(),
      timezone: activeTimezone,
      policy: schedulePolicy,
    }) ??
    'check_in';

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

  const handleConfirmPendingEmployee = (emp: EmployeePublic) => {
    statusSeqRef.current += 1;
    setSelectedEmployee(emp);
    setPendingConfirm(null);
    setPickerSearch('');
    setPickerExpanded(false);
    setSearchResults([]);
    setCustomFullName('');
    setCustomPosition('');
    setStatusData(null);
    setJustSubmitted(null);
  };

  const handleResetIdentity = () => {
    if (activeEmployee?.bound_device) return;
    statusSeqRef.current += 1;
    setStatusLoading(false);
    setSelectedEmployee(null);
    setPendingConfirm(null);
    setPickerSearch('');
    setPickerExpanded(true);
    setSearchResults([]);
    setCustomFullName('');
    setCustomPosition('');
    setStatusData(null);
    setJustSubmitted(null);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(LAST_IDENTITY_STORAGE_KEY);
    }
  };

  const activeTzShort = getTimezoneShortLabel(activeTimezone);

  return (
    <div className="flex min-h-dvh w-full flex-col overflow-x-clip bg-[#F9FAFB]">
      <InAppBrowserBanner />

      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand-logo.png"
              alt="Logo GMM"
              className="h-7 w-7 shrink-0 object-contain"
            />
            <h1 className="truncate text-sm font-bold tracking-tight text-zinc-950">
              {headerTitle}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {activeEmployee?.bound_device && (
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="inline-flex min-h-9 items-center gap-1 rounded-full border border-zinc-200 bg-white px-2.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
              >
                <CalendarDays className="h-3 w-3 text-zinc-500" />
                Riwayat
              </button>
            )}
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-semibold text-zinc-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {activeTzShort}
            </span>
          </div>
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
                  {effectiveSchedule?.checkOutLabel === 'Sabtu fleksibel'
                    ? 'Pulang fleksibel (Sabtu)'
                    : `Pulang ≥ ${schedulePolicy.checkOutStartTime}`}
                </span>
              )}
            </div>
          )}
        </section>

        {!initialLoading && !initialError && <PwaInstallBanner />}

        {!initialLoading &&
          !initialError &&
          (isInsideRadius || isCompleted || isWaitingForCheckOut) && (
            <WebPushBanner
              vapidPublicKey={settings?.vapidPublicKey}
              employeeId={activeEmployee?.id}
              employeeName={activeEmployee?.full_name}
              deviceHash={deviceHash}
            />
          )}

        {initialLoading ? (
          <div className="rounded-2xl border border-zinc-200/80 bg-white p-8 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            <LoadingSpinner label="Menyiapkan halaman absensi..." />
          </div>
        ) : initialError ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 shadow-xs">
            <div role="alert" className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">Sistem Belum Siap</p>
                <p className="mt-1 text-xs leading-relaxed text-amber-900">
                  {initialError}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => setInitialAttempt((attempt) => attempt + 1)}
              className="mt-3 min-h-11 w-full border-amber-300 bg-white text-amber-950 hover:bg-amber-100"
            >
              Coba lagi
            </Button>
          </div>
        ) : justSubmitted ? (
          <AttendanceSuccessCard
            employee={justSubmitted.result.employee}
            log={justSubmitted.result.log}
            onResetIdentity={handleResetIdentity}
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
              if (target) {
                void fetchStatusByEmployee(
                  target,
                  activeTimezone,
                  deviceHash,
                  locationVerification?.locationToken
                );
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
            <GpsStatusBanner
              geo={geo}
              locationVerification={locationVerification}
              verifyingLocation={verifyingLocation}
              verifyError={verifyLocationError}
              requiresLocationVerification={requiresRadiusGate}
              isExemptEmployee={isExemptEmployee}
              onRefresh={handleRefreshLocation}
            />

            {showExemptOutsideLookup && (
              <section className="space-y-3 rounded-2xl border border-sky-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
                <div className="space-y-0.5">
                  <h2 className="text-sm font-semibold text-zinc-950">
                    Khusus Karyawan Bebas Lokasi
                  </h2>
                  <p className="text-xs leading-relaxed text-zinc-500">
                    Untuk karyawan dengan izin absen dari mana saja. Ketik
                    minimal 3 huruf nama Anda.
                  </p>
                </div>

                {pendingConfirm ? (
                  <EmployeeConfirmCard
                    employee={pendingConfirm}
                    onCancel={() => setPendingConfirm(null)}
                    onConfirm={() => {
                      handleConfirmPendingEmployee(pendingConfirm);
                    }}
                  />
                ) : (
                  <div className="space-y-2.5">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                      <Input
                        id="input-exempt-employee-search"
                        type="search"
                        value={pickerSearch}
                        onChange={(e) => {
                          const next = e.target.value;
                          setPickerSearch(next);
                          if (next.trim().length < 3) {
                            setSearchResults([]);
                            setSearchError(null);
                            setSearchLoading(false);
                          }
                        }}
                        placeholder="Ketik minimal 3 huruf nama Anda..."
                        autoComplete="off"
                        className="h-11 border-zinc-200 bg-zinc-50/70 pl-9 text-base focus:bg-white sm:text-sm"
                      />
                    </div>

                    {pickerSearch.trim().length > 0 &&
                    pickerSearch.trim().length < 3 ? (
                      <p className="px-1 text-[11px] text-zinc-500">
                        Ketik minimal 3 huruf untuk menampilkan hasil.
                      </p>
                    ) : pickerSearch.trim().length >= 3 ? (
                      <div className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200/80 bg-white">
                        {searchLoading ? (
                          <div className="flex items-center justify-center gap-2 px-3 py-4 text-xs text-zinc-500">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Mencari nama...
                          </div>
                        ) : searchError ? (
                          <p className="px-3 py-4 text-center text-xs text-red-700">
                            {searchError}
                          </p>
                        ) : searchResults.length === 0 ? (
                          <p className="px-3 py-4 text-center text-xs leading-relaxed text-zinc-500">
                            Nama tidak ditemukan di daftar karyawan Bebas Lokasi.
                            Karyawan reguler wajib absen di dalam radius kantor.
                          </p>
                        ) : (
                          searchResults.map((emp) => {
                            const empNeedsPos =
                              emp.needs_position ??
                              isEmployeePositionUnset(emp.position);
                            const empNeedsFullName =
                              emp.needs_full_name ??
                              needsEmployeeFullNameInput(
                                emp.full_name,
                                emp.position
                              );
                            return (
                              <button
                                key={emp.id}
                                type="button"
                                onClick={() => setPendingConfirm(emp)}
                                className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-zinc-50"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-zinc-900">
                                    {emp.full_name}
                                  </p>
                                  <p
                                    className={`truncate text-[11px] ${
                                      empNeedsPos
                                        ? 'font-medium text-amber-700'
                                        : 'text-sky-700'
                                    }`}
                                  >
                                    {empNeedsPos
                                      ? empNeedsFullName
                                        ? 'Bebas Lokasi • Lengkapi nama & jabatan'
                                        : 'Bebas Lokasi • Jabatan belum diisi'
                                      : `Bebas Lokasi • ${emp.position}`}
                                  </p>
                                </div>
                                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                              </button>
                            );
                          })
                        )}
                      </div>
                    ) : null}
                  </div>
                )}
              </section>
            )}

            {isInsideRadius && (
              <>
                <section className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
                  {/* Otomatisasi Mode Masuk / Pulang Sesuai Jam & Status */}
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      {effectiveActionType === 'check_in' ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 py-1 text-xs font-semibold text-white">
                          <LogIn className="h-3.5 w-3.5" />
                          Absen Masuk
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white">
                          <LogOut className="h-3.5 w-3.5" />
                          Absen Pulang
                        </span>
                      )}
                      <span className="text-[11px] text-zinc-500">
                        {isCheckInLocked
                          ? 'Sudah masuk hari ini'
                          : 'Otomatis sesuai jam'}
                      </span>
                    </div>
                  </div>

                  {/* Identifikasi Karyawan: Terkunci per HP / Konfirmasi / Cari min 3 huruf */}
                  {!activeEmployee && !identifySettled ? (
                    <div className="flex items-center justify-center gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-4 text-xs text-zinc-500">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Memeriksa perangkat terdaftar...
                    </div>
                  ) : !activeEmployee &&
                    locationVerification?.unclaimedCount === 0 ? (
                    <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-950">
                      <div className="flex items-center gap-2 font-semibold">
                        <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
                        Perangkat Belum Terdaftar
                      </div>
                      <p className="leading-relaxed text-amber-900">
                        Semua karyawan aktif sudah terhubung dengan HP
                        masing-masing. Jika Anda karyawan baru atau baru ganti
                        HP, hubungi Admin untuk menambah akun atau melakukan{' '}
                        <strong>Reset HP</strong>.
                      </p>
                    </div>
                  ) : pendingConfirm ? (
                    <EmployeeConfirmCard
                      employee={pendingConfirm}
                      onCancel={() => setPendingConfirm(null)}
                      onConfirm={() => {
                        handleConfirmPendingEmployee(pendingConfirm);
                      }}
                    />
                  ) : activeEmployee && !pickerExpanded ? (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-950 text-xs font-bold text-white">
                          {getInitials(activeEmployee.full_name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-sm font-semibold text-zinc-950">
                              {activeEmployee.full_name}
                            </p>
                            <UserCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            {activeEmployee.geofence_exempt && (
                              <span className="inline-flex shrink-0 items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                                Bebas Lokasi
                              </span>
                            )}
                          </div>
                          <p
                            className={`truncate text-xs ${
                              needsPositionInput
                                ? 'font-medium text-amber-700'
                                : 'text-zinc-500'
                            }`}
                          >
                            {needsPositionInput
                              ? needsFullNameInput
                                ? 'Lengkapi nama lengkap & jabatan'
                                : 'Lengkapi jabatan saat absen'
                              : activeEmployee.position}
                          </p>
                        </div>
                      </div>
                      {activeEmployee.bound_device ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                          <Smartphone className="h-3 w-3" />
                          Terhubung
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setPickerExpanded(true);
                            setPendingConfirm(null);
                          }}
                          className="min-h-11 shrink-0 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
                        >
                          Ganti
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-700">
                          Cari Nama Anda
                        </span>
                        {activeEmployee && !activeEmployee.bound_device && (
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
                          onChange={(e) => {
                            const next = e.target.value;
                            setPickerSearch(next);
                            if (next.trim().length < 3) {
                              setSearchResults([]);
                              setSearchError(null);
                              setSearchLoading(false);
                            }
                          }}
                          placeholder="Ketik minimal 3 huruf nama Anda..."
                          autoComplete="off"
                          className="h-11 border-zinc-200 bg-zinc-50/70 pl-9 text-base focus:bg-white sm:text-sm"
                        />
                      </div>

                      {pickerSearch.trim().length > 0 &&
                      pickerSearch.trim().length < 3 ? (
                        <p className="px-1 text-[11px] text-zinc-500">
                          Ketik minimal 3 huruf untuk menampilkan hasil.
                        </p>
                      ) : pickerSearch.trim().length >= 3 ? (
                        <div className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200/80 bg-white">
                          {searchLoading ? (
                            <div className="flex items-center justify-center gap-2 px-3 py-4 text-xs text-zinc-500">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Mencari nama...
                            </div>
                          ) : searchError ? (
                            <p className="px-3 py-4 text-center text-xs text-red-700">
                              {searchError}
                            </p>
                          ) : searchResults.length === 0 ? (
                            <p className="px-3 py-4 text-center text-xs leading-relaxed text-zinc-500">
                              Nama tidak ditemukan di daftar karyawan aktif.
                              Pastikan ejaan benar atau hubungi Admin.
                            </p>
                          ) : (
                            searchResults.map((emp) => {
                              const empNeedsPos =
                                emp.needs_position ??
                                isEmployeePositionUnset(emp.position);
                              const empNeedsFullName =
                                emp.needs_full_name ??
                                needsEmployeeFullNameInput(
                                  emp.full_name,
                                  emp.position
                                );
                              return (
                                <button
                                  key={emp.id}
                                  type="button"
                                  onClick={() => setPendingConfirm(emp)}
                                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-zinc-50"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-semibold text-zinc-900">
                                      {emp.full_name}
                                    </p>
                                    <p
                                      className={`truncate text-[11px] ${
                                        emp.bound_to_other_device
                                          ? 'font-medium text-red-600'
                                          : empNeedsPos
                                            ? 'font-medium text-amber-700'
                                            : 'text-zinc-500'
                                      }`}
                                    >
                                      {emp.bound_to_other_device
                                        ? 'Sudah terhubung dengan HP lain'
                                        : empNeedsPos
                                          ? empNeedsFullName
                                            ? 'Lengkapi nama lengkap & jabatan'
                                            : 'Jabatan belum diisi'
                                          : emp.position}
                                    </p>
                                  </div>
                                  <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                                </button>
                              );
                            })
                          )}
                        </div>
                      ) : (
                        <p className="px-1 text-[11px] text-zinc-500">
                          Untuk menghindari salah pilih nama, ketik minimal 3
                          huruf dari nama Anda.
                        </p>
                      )}
                    </div>
                  )}

                  {activeEmployee &&
                    !pickerExpanded &&
                    !pendingConfirm &&
                    (needsPositionInput || needsFullNameInput) && (
                      <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                        <div>
                          <p className="text-xs font-semibold text-amber-950">
                            Lengkapi Data Anda (Sekali Saja)
                          </p>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-amber-800">
                            {needsFullNameInput
                              ? 'Masukkan nama lengkap dan jabatan/posisi Anda. Data akan tersimpan otomatis setelah absen pertama.'
                              : 'Masukkan jabatan/posisi Anda (jangan isi "Karyawan"). Data akan tersimpan otomatis setelah absen pertama.'}
                          </p>
                        </div>

                        {needsFullNameInput && (
                          <div className="space-y-1">
                            <Label
                              htmlFor="input-self-fullname"
                              className="text-xs font-medium text-zinc-900"
                            >
                              Nama Lengkap{' '}
                              <span className="text-red-500">*</span>
                            </Label>
                            <Input
                              ref={fullNameInputRef}
                              id="input-self-fullname"
                              type="text"
                              value={customFullName}
                              onChange={(e) =>
                                setCustomFullName(e.target.value)
                              }
                              placeholder="Contoh: Antonius Manoppo"
                              maxLength={120}
                              autoComplete="name"
                              className="h-11 border-amber-200 bg-white text-base focus:border-zinc-950 sm:text-sm"
                            />
                            {customFullName.trim().length > 0 &&
                              fullNameCheck &&
                              !fullNameCheck.valid && (
                                <p className="text-[11px] font-medium text-red-700">
                                  {fullNameCheck.error}
                                </p>
                              )}
                          </div>
                        )}

                        {needsPositionInput && (
                          <div className="space-y-1">
                            <Label
                              htmlFor="input-self-position"
                              className="text-xs font-medium text-zinc-900"
                            >
                              Jabatan / Posisi{' '}
                              <span className="text-red-500">*</span>
                            </Label>
                            <Input
                              ref={positionInputRef}
                              id="input-self-position"
                              type="text"
                              value={customPosition}
                              onChange={(e) =>
                                setCustomPosition(e.target.value)
                              }
                              placeholder="Contoh: Admin Sales, Kasir, Spv Ops"
                              maxLength={120}
                              className="h-11 border-amber-200 bg-white text-base focus:border-zinc-950 sm:text-sm"
                            />
                            {customPosition.trim().length > 0 &&
                              positionCheck &&
                              !positionCheck.valid && (
                                <p className="text-[11px] font-medium text-red-700">
                                  {positionCheck.error}
                                </p>
                              )}
                          </div>
                        )}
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

                {activeEmployee && !pickerExpanded && !pendingConfirm && (
                  <CameraAutoCapture
                    employeeId={activeEmployee.id}
                    fullName={effectiveFullName}
                    position={effectivePosition}
                    needsFullName={needsFullNameInput}
                    needsPosition={needsPositionInput}
                    actionType={effectiveActionType}
                    geo={geo}
                    locationVerification={locationVerification}
                    locationLabel={
                      locationVerification?.officeName ?? geo.dmsText
                    }
                    deviceHash={deviceHash}
                    timezone={activeTimezone}
                    statusBlockReason={activeBlockReason}
                    isGeofenceExempt={isExemptEmployee}
                    autoStart={Boolean(
                      activeEmployee &&
                        !pickerExpanded &&
                        !pendingConfirm &&
                        !needsFullNameInput &&
                        !needsPositionInput &&
                        !statusLoading &&
                        statusData !== null &&
                        !activeBlockReason
                    )}
                    onSuccess={(result, previewDataUrl) => {
                      setJustSubmitted({ result, previewDataUrl });
                      setSelectedEmployee(result.employee);
                      setCustomFullName('');
                      setCustomPosition('');
                    }}
                    onMissingField={(field) => {
                      const targetRef =
                        field === 'fullName'
                          ? fullNameInputRef
                          : positionInputRef;
                      window.setTimeout(() => {
                        targetRef.current?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'center',
                        });
                        targetRef.current?.focus();
                      }, 0);
                    }}
                    onConflictRefresh={() => {
                      if (activeEmployee) {
                        void fetchStatusByEmployee(
                          activeEmployee,
                          activeTimezone,
                          deviceHash,
                          locationVerification?.locationToken
                        );
                      }
                    }}
                  />
                )}
              </>
            )}
          </>
        )}
      </main>

      {activeEmployee?.bound_device && (
        <MyHistoryModal
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          employeeName={activeEmployee.full_name}
        />
      )}
    </div>
  );
}
