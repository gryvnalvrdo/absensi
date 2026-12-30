'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  LogIn,
  LogOut,
  Search,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { InAppBrowserBanner } from '@/components/shared/InAppBrowserBanner';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AttendanceSuccessCard } from '@/features/attendance/components/AttendanceSuccessCard';
import { CameraAutoCapture } from '@/features/attendance/components/CameraAutoCapture';
import { EmployeeConfirmCard } from '@/features/attendance/components/EmployeeConfirmCard';
import { EmployeeHeroClockCard } from '@/features/attendance/components/EmployeeHeroClockCard';
import { EmployeeTodayStatusCard } from '@/features/attendance/components/EmployeeTodayStatusCard';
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

interface RecognizedEmployeeSession {
  employee: {
    id: string;
    fullName: string;
    position: string;
  };
  today: {
    date: string;
    completionStatus: string;
    checkInTime: string | null;
    checkOutTime: string | null;
    isLate: boolean;
    lateMinutes: number | null;
    workDurationMinutes: number | null;
    timezone: string;
  };
}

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
  const statusSeqRef = useRef(0);
  const lookupSeqRef = useRef(0);

  const [justSubmitted, setJustSubmitted] = useState<{
    result: AttendanceSubmitResult;
    previewDataUrl: string;
  } | null>(null);
  const [recognizedSession, setRecognizedSession] =
    useState<RecognizedEmployeeSession | null>(null);
  const [pushSyncTrigger, setPushSyncTrigger] = useState(0);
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
            prev.session_verified === nextEmp.session_verified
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
          recognizedSession?: RecognizedEmployeeSession | null;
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
        setRecognizedSession(json.data.recognizedSession ?? null);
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
    if (justSubmitted || !selectedEmployee) return;
    if (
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

  const refreshRecognizedSession = useCallback(async () => {
    try {
      const res = await fetch('/api/attendance/my-history', {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = (await res.json()) as ApiResponse<{
        employee: { id: string; full_name: string; position: string };
        today?: RecognizedEmployeeSession['today'];
      }>;
      if (json.success && json.data?.today) {
        setRecognizedSession({
          employee: {
            id: json.data.employee.id,
            fullName: json.data.employee.full_name,
            position: json.data.employee.position,
          },
          today: json.data.today,
        });
      }
    } catch {
      // Abaikan kegagalan sementara saat memuat status pribadi
    }
  }, []);

  const handleResetIdentity = () => {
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
    setRecognizedSession(null);
    setHistoryOpen(false);
    void fetch('/api/attendance/my-history', { method: 'DELETE' }).catch(
      () => {}
    );
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(LAST_IDENTITY_STORAGE_KEY);
    }
  };

  const isSearchCollapsedForCompleted = Boolean(
    !activeEmployee &&
      !pickerExpanded &&
      !pendingConfirm &&
      recognizedSession?.today.completionStatus === 'complete'
  );

  const activeTzShort = getTimezoneShortLabel(activeTimezone);

  return (
    <div className="flex min-h-dvh w-full flex-col overflow-x-clip bg-[#FAFAFA]">
      <InAppBrowserBanner />

      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between gap-3 px-4 lg:max-w-4xl lg:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand-logo.png"
              alt="Logo GMM"
              className="h-7 w-7 shrink-0 object-contain"
            />
            <h1 className="truncate text-lg font-bold tracking-tight text-zinc-950">
              {headerTitle}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
            >
              <CalendarDays className="h-3.5 w-3.5 text-zinc-600" />
              Riwayat
            </button>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-semibold text-zinc-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {activeTzShort}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 space-y-3.5 px-4 pt-4 pb-36 lg:max-w-4xl lg:px-6 lg:pb-12">
        {initialLoading ||
        initialError ||
        justSubmitted ||
        isCompleted ||
        isWaitingForCheckOut ? (
          <div className="mx-auto w-full max-w-md space-y-3.5">
            <EmployeeHeroClockCard
              serverNow={serverNow}
              activeTimezone={activeTimezone}
              schedulePolicy={schedulePolicy}
              effectiveSchedule={effectiveSchedule}
              isPastLateCutoff={isPastLateCutoff}
            />

            {!initialLoading && !initialError && <PwaInstallBanner />}

            {!initialLoading && !initialError && (
              <WebPushBanner
                vapidPublicKey={settings?.vapidPublicKey}
                employeeId={activeEmployee?.id ?? recognizedSession?.employee.id}
                employeeName={
                  activeEmployee?.full_name ??
                  recognizedSession?.employee.fullName
                }
                deviceHash={deviceHash}
                syncTrigger={pushSyncTrigger}
              />
            )}

            {!initialLoading &&
              !initialError &&
              recognizedSession &&
              !justSubmitted &&
              !isCompleted &&
              !isWaitingForCheckOut && (
                <EmployeeTodayStatusCard
                  employeeName={recognizedSession.employee.fullName}
                  completionStatus={recognizedSession.today.completionStatus}
                  checkInTime={recognizedSession.today.checkInTime ?? null}
                  checkOutTime={recognizedSession.today.checkOutTime ?? null}
                  onOpenHistory={() => setHistoryOpen(true)}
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
            ) : isCompleted && statusData?.employee ? (
              <div className="space-y-3 rounded-2xl border border-emerald-200 bg-white p-5 text-center shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-zinc-950">
                    Absensi Hari Ini Sudah Lengkap
                  </p>
                  <p className="text-xs leading-relaxed text-zinc-600">
                    Data absensi untuk {statusData.employee.full_name} hari ini
                    sudah tersimpan. Detail jam hanya ditampilkan di browser yang
                    pernah mengirim absen.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleResetIdentity}
                  className="min-h-10 border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Ganti Nama
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3.5 lg:grid lg:grid-cols-[minmax(0,1fr)_390px] lg:items-start lg:gap-5 lg:space-y-0">
            <div className="space-y-3.5">
              <EmployeeHeroClockCard
                serverNow={serverNow}
                activeTimezone={activeTimezone}
                schedulePolicy={schedulePolicy}
                effectiveSchedule={effectiveSchedule}
                isPastLateCutoff={isPastLateCutoff}
              />

              <PwaInstallBanner />

              <WebPushBanner
                vapidPublicKey={settings?.vapidPublicKey}
                employeeId={activeEmployee?.id ?? recognizedSession?.employee.id}
                employeeName={
                  activeEmployee?.full_name ??
                  recognizedSession?.employee.fullName
                }
                deviceHash={deviceHash}
                syncTrigger={pushSyncTrigger}
              />

              {recognizedSession && (
                <EmployeeTodayStatusCard
                  employeeName={recognizedSession.employee.fullName}
                  completionStatus={recognizedSession.today.completionStatus}
                  checkInTime={recognizedSession.today.checkInTime ?? null}
                  checkOutTime={recognizedSession.today.checkOutTime ?? null}
                  onOpenHistory={() => setHistoryOpen(true)}
                />
              )}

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
                      <label htmlFor="input-exempt-employee-search" className="sr-only">
                        Cari nama karyawan Bebas Lokasi
                      </label>
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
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
                        placeholder="Ketik min. 3 huruf nama..."
                        autoComplete="off"
                        className="h-11 border-zinc-200 bg-zinc-50/70 pl-9 text-base focus:bg-white sm:text-sm"
                      />
                    </div>

                    {pickerSearch.trim().length > 0 &&
                    pickerSearch.trim().length < 3 ? (
                      <p className="px-1 text-xs text-zinc-600">
                        Ketik minimal 3 huruf untuk menampilkan hasil.
                      </p>
                    ) : pickerSearch.trim().length >= 3 ? (
                      <div className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200/80 bg-white">
                        {searchLoading ? (
                          <div className="flex items-center justify-center gap-2 px-3 py-4 text-xs text-zinc-600">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Mencari nama...
                          </div>
                        ) : searchError ? (
                          <p className="px-3 py-4 text-center text-xs text-red-700">
                            {searchError}
                          </p>
                        ) : searchResults.length === 0 ? (
                          <p className="px-3 py-4 text-center text-xs leading-relaxed text-zinc-600">
                            Nama tidak ditemukan di daftar Bebas Lokasi. Cek
                            ejaan Anda, pastikan berada di area kantor untuk
                            karyawan reguler, atau hubungi Admin HR.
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
                                    className={`truncate text-xs ${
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
                                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" />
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
                {isSearchCollapsedForCompleted ? (
                  <section className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
                    <p className="text-xs leading-relaxed text-zinc-600">
                      Ingin mengabsenkan rekan lain di perangkat ini?
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPickerExpanded(true)}
                      className="min-h-10 shrink-0 rounded-xl border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                    >
                      Cari Nama Lain
                    </Button>
                  </section>
                ) : (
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
                      <span className="text-xs text-zinc-600">
                        {isCheckInLocked
                          ? 'Sudah masuk hari ini'
                          : 'Otomatis sesuai jam'}
                      </span>
                    </div>
                  </div>

                  {/* Identifikasi Karyawan: Konfirmasi / Cari min 3 huruf */}
                  {pendingConfirm ? (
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
                              <span className="inline-flex shrink-0 items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800">
                                Bebas Lokasi
                              </span>
                            )}
                          </div>
                          <p
                            className={`truncate text-xs ${
                              needsPositionInput
                                ? 'font-medium text-amber-700'
                                : 'text-zinc-600'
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
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="input-employee-search"
                          className="text-xs font-semibold text-zinc-700"
                        >
                          Cari Nama Anda
                        </label>
                        {activeEmployee && (
                          <button
                            type="button"
                            onClick={() => setPickerExpanded(false)}
                            className="text-xs font-medium text-zinc-600 hover:text-zinc-900"
                          >
                            Batal
                          </button>
                        )}
                      </div>

                      <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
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
                          placeholder="Ketik min. 3 huruf nama..."
                          autoComplete="off"
                          className="h-11 border-zinc-200 bg-zinc-50/70 pl-9 text-base focus:bg-white sm:text-sm"
                        />
                      </div>

                      {pickerSearch.trim().length > 0 &&
                      pickerSearch.trim().length < 3 ? (
                        <p className="px-1 text-xs text-zinc-600">
                          Ketik minimal 3 huruf untuk menampilkan hasil.
                        </p>
                      ) : pickerSearch.trim().length >= 3 ? (
                        <div className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200/80 bg-white">
                          {searchLoading ? (
                            <div className="flex items-center justify-center gap-2 px-3 py-4 text-xs text-zinc-600">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Mencari nama...
                            </div>
                          ) : searchError ? (
                            <p className="px-3 py-4 text-center text-xs text-red-700">
                              {searchError}
                            </p>
                          ) : searchResults.length === 0 ? (
                            <p className="px-3 py-4 text-center text-xs leading-relaxed text-zinc-600">
                              Nama tidak ditemukan di daftar karyawan aktif.
                              Periksa ejaan nama Anda atau hubungi Admin HR jika
                              belum terdaftar / dinonaktifkan.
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
                                      className={`truncate text-xs ${
                                        empNeedsPos
                                          ? 'font-medium text-amber-700'
                                          : 'text-zinc-600'
                                      }`}
                                    >
                                      {empNeedsPos
                                        ? empNeedsFullName
                                          ? 'Lengkapi nama lengkap & jabatan'
                                          : 'Jabatan belum diisi'
                                        : emp.position}
                                    </p>
                                  </div>
                                  <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" />
                                </button>
                              );
                            })
                          )}
                        </div>
                      ) : (
                        <p className="px-1 text-xs text-zinc-600">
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
                          <p className="mt-0.5 text-xs leading-relaxed text-amber-900">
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
                                <p className="text-xs font-medium text-red-700">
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
                              placeholder="Contoh: Admin Sales, Kasir"
                              maxLength={120}
                              className="h-11 border-amber-200 bg-white text-base focus:border-zinc-950 sm:text-sm"
                            />
                            {customPosition.trim().length > 0 &&
                              positionCheck &&
                              !positionCheck.valid && (
                                <p className="text-xs font-medium text-red-700">
                                  {positionCheck.error}
                                </p>
                              )}
                          </div>
                        )}
                      </div>
                    )}

                  {statusLoading && activeEmployee && (
                    <p className="text-xs text-zinc-600">Memeriksa status...</p>
                  )}

                  {!statusLoading &&
                    !activeBlockReason &&
                    statusData?.completionStatus === 'check_in_only' && (
                      <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                        <span>
                          {statusData.todayLog ? (
                            <>
                              Sudah absen masuk pukul{' '}
                              <strong className="tabular-nums">
                                {formatTimeId(
                                  statusData.todayLog.check_in_at,
                                  statusData.todayLog.check_in_timezone ??
                                    statusData.effectiveTimezone
                                )}
                              </strong>
                            </>
                          ) : (
                            'Absen masuk hari ini sudah tercatat. Lanjutkan absen pulang dengan kamera.'
                          )}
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
                )}
              </>
            )}
            </div>

            <div className="space-y-3.5 lg:sticky lg:top-20">
              {isInsideRadius &&
              activeEmployee &&
              !pickerExpanded &&
              !pendingConfirm ? (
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
                    setPushSyncTrigger((n) => n + 1);
                    void refreshRecognizedSession();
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
              ) : (
                <section className="hidden rounded-2xl border border-dashed border-zinc-200 bg-white/80 p-6 text-center shadow-[0_1px_2px_rgba(16,24,40,0.03)] lg:block">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-zinc-100 text-zinc-700">
                    <Camera className="h-5 w-5" />
                  </div>
                  <h2 className="mt-3 text-sm font-semibold text-zinc-900">
                    Kamera Verifikasi Wajah
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                    {isInsideRadius
                      ? 'Pilih dan konfirmasi nama Anda di sebelah kiri untuk mengaktifkan kamera absen.'
                      : 'Pastikan lokasi Anda berada di dalam area kantor atau gunakan pencarian Bebas Lokasi di sebelah kiri.'}
                  </p>
                </section>
              )}
            </div>
          </div>
        )}
      </main>

      <MyHistoryModal
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        employeeName={
          recognizedSession?.employee.fullName ??
          activeEmployee?.full_name ??
          'Perangkat Ini'
        }
      />
    </div>
  );
}
