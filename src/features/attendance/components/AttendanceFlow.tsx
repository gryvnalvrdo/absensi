'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { InAppBrowserBanner } from '@/components/shared/InAppBrowserBanner';
import { LiveClock } from '@/components/shared/LiveClock';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { CheckInStatusBadge } from '@/components/shared/StatusBadge';
import { LAST_EMPLOYEE_STORAGE_KEY } from '@/lib/constants';
import { formatTimeId, formatTimeShort, getTimezoneShortLabel } from '@/lib/date/timeHelper';
import { AttendanceSuccessCard } from '@/features/attendance/components/AttendanceSuccessCard';
import { CameraAutoCapture } from '@/features/attendance/components/CameraAutoCapture';
import { EmployeeSelector } from '@/features/attendance/components/EmployeeSelector';
import { GpsStatusBanner } from '@/features/attendance/components/GpsStatusBanner';
import { useDeviceHash } from '@/features/attendance/hooks/useDeviceHash';
import { useGeolocation } from '@/features/attendance/hooks/useGeolocation';
import type {
  ApiResponse,
  AttendanceStatusResponse,
  AttendanceSubmitResult,
  EmployeePublic,
  PublicOfficeSettings,
} from '@/types/attendance';

export function AttendanceFlow() {
  const [employees, setEmployees] = useState<EmployeePublic[]>([]);
  const [settings, setSettings] = useState<PublicOfficeSettings | null>(null);
  const [serverNow, setServerNow] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [initialError, setInitialError] = useState<string | null>(null);

  const [selectedEmployee, setSelectedEmployee] =
    useState<EmployeePublic | null>(null);
  const [statusData, setStatusData] = useState<AttendanceStatusResponse | null>(
    null
  );
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [justSubmitted, setJustSubmitted] = useState<{
    result: AttendanceSubmitResult;
    previewDataUrl: string;
  } | null>(null);

  const deviceHash = useDeviceHash();

  const fetchStatusForEmployee = useCallback(async (employeeId: string) => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const res = await fetch(
        `/api/attendance/status?employeeId=${encodeURIComponent(employeeId)}`,
        { cache: 'no-store' }
      );
      const json = (await res.json()) as ApiResponse<AttendanceStatusResponse>;
      if (!res.ok || !json.success || !json.data) {
        setStatusData(null);
        setStatusError(json.error ?? 'Gagal memeriksa status absensi Anda.');
        return;
      }
      setStatusData(json.data);
      setSettings(json.data.settings);
      setServerNow(json.data.serverNow);
    } catch {
      setStatusError(
        'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.'
      );
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadInitial() {
      setInitialLoading(true);
      setInitialError(null);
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
              json.error ?? 'Gagal memuat data awal absensi dari server.'
            );
          }
          return;
        }

        if (cancelled) return;
        setEmployees(json.data.employees);
        setSettings(json.data.settings);
        setServerNow(json.data.serverNow);

        const savedId = window.localStorage.getItem(LAST_EMPLOYEE_STORAGE_KEY);
        if (savedId) {
          const found = json.data.employees.find((emp) => emp.id === savedId);
          if (found) {
            setSelectedEmployee(found);
            void fetchStatusForEmployee(found.id);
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
  }, [fetchStatusForEmployee]);

  const handleSelectEmployee = (employee: EmployeePublic | null) => {
    setSelectedEmployee(employee);
    setJustSubmitted(null);
    setStatusData(null);
    setStatusError(null);

    if (employee) {
      window.localStorage.setItem(LAST_EMPLOYEE_STORAGE_KEY, employee.id);
      void fetchStatusForEmployee(employee.id);
    } else {
      window.localStorage.removeItem(LAST_EMPLOYEE_STORAGE_KEY);
    }
  };

  const needsCapture =
    !justSubmitted &&
    statusData !== null &&
    (statusData.phase === 'needs_check_in' ||
      statusData.phase === 'needs_check_out');

  const geo = useGeolocation(
    settings?.office_lat ?? null,
    settings?.office_lng ?? null,
    settings?.radius_meters ?? null,
    needsCapture
  );

  const timezone = settings?.timezone ?? 'Asia/Makassar';
  const tzLabel = getTimezoneShortLabel(timezone);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <InAppBrowserBanner />

      <header className="border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
              Absensi Live
            </p>
            <h1 className="text-base font-bold text-slate-900 sm:text-lg">
              {settings?.office_name ?? 'Sistem Absensi'}
            </h1>
            {settings && (
              <p className="flex items-center gap-1 text-[11px] text-slate-500">
                <MapPin className="h-3 w-3" />
                Masuk {formatTimeShort(settings.open_time)}–
                {formatTimeShort(settings.work_start_time)} • Pulang{' '}
                {formatTimeShort(settings.work_end_time)} {tzLabel}
              </p>
            )}
          </div>
          <LiveClock serverNowIso={serverNow} timezone={timezone} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl flex-1 space-y-4 px-4 py-5">
        {initialLoading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8">
            <LoadingSpinner label="Memuat daftar anggota & lokasi absen..." />
          </div>
        ) : initialError ? (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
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
        ) : (
          <>
            <EmployeeSelector
              employees={employees}
              selectedEmployee={selectedEmployee}
              onSelect={handleSelectEmployee}
            />

            {selectedEmployee && statusLoading && (
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <LoadingSpinner label="Memeriksa status kehadiran hari ini..." />
              </div>
            )}

            {selectedEmployee && statusError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
                {statusError}
              </div>
            )}

            {justSubmitted && (
              <AttendanceSuccessCard
                employee={justSubmitted.result.employee}
                log={justSubmitted.result.log}
                timezone={justSubmitted.result.timezone}
                workDurationMinutes={justSubmitted.result.workDurationMinutes}
                previewDataUrl={justSubmitted.previewDataUrl}
                justSubmittedAction={justSubmitted.result.actionType}
                onRefreshStatus={() => {
                  setJustSubmitted(null);
                  if (selectedEmployee) {
                    void fetchStatusForEmployee(selectedEmployee.id);
                  }
                }}
              />
            )}

            {!justSubmitted &&
              selectedEmployee &&
              statusData &&
              (statusData.phase === 'completed' ||
                statusData.phase === 'excused_or_sick') &&
              statusData.todayLog && (
                <AttendanceSuccessCard
                  employee={statusData.employee}
                  log={statusData.todayLog}
                  timezone={statusData.settings.timezone}
                  workDurationMinutes={statusData.workDurationMinutes}
                  onRefreshStatus={() =>
                    void fetchStatusForEmployee(selectedEmployee.id)
                  }
                />
              )}

            {!justSubmitted &&
              selectedEmployee &&
              statusData &&
              (statusData.phase === 'needs_check_in' ||
                statusData.phase === 'needs_check_out') &&
              statusData.actionType && (
                <>
                  {statusData.phase === 'needs_check_out' &&
                    statusData.todayLog && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                          <span>
                            Masuk tercatat pukul{' '}
                            <span className="font-bold tabular-nums">
                              {formatTimeId(
                                statusData.todayLog.check_in_at,
                                statusData.settings.timezone
                              )}
                            </span>
                          </span>
                        </div>
                        <CheckInStatusBadge
                          status={statusData.todayLog.status}
                        />
                      </div>
                    )}

                  <GpsStatusBanner
                    geo={geo}
                    officeName={statusData.settings.office_name}
                    radiusMeters={statusData.settings.radius_meters}
                  />

                  <CameraAutoCapture
                    employee={statusData.employee}
                    actionType={statusData.actionType}
                    geo={geo}
                    deviceHash={deviceHash}
                    timezone={statusData.settings.timezone}
                    requirePin={statusData.settings.require_pin}
                    scheduleAllowed={statusData.canSubmit}
                    scheduleBlockReason={statusData.blockReason}
                    onSuccess={(result, previewDataUrl) => {
                      setJustSubmitted({ result, previewDataUrl });
                    }}
                  />
                </>
              )}
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-4">
        <div className="mx-auto flex max-w-xl items-center justify-center text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
            Verifikasi Kamera Live &amp; GPS Server
          </span>
        </div>
      </footer>
    </div>
  );
}
