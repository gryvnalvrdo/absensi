'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  LogIn,
  LogOut,
  ShieldCheck,
  User,
} from 'lucide-react';
import { InAppBrowserBanner } from '@/components/shared/InAppBrowserBanner';
import { LiveClock } from '@/components/shared/LiveClock';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { CheckInStatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AttendanceSuccessCard } from '@/features/attendance/components/AttendanceSuccessCard';
import { CameraAutoCapture } from '@/features/attendance/components/CameraAutoCapture';
import { GpsStatusBanner } from '@/features/attendance/components/GpsStatusBanner';
import { useDeviceHash } from '@/features/attendance/hooks/useDeviceHash';
import { useGeolocation } from '@/features/attendance/hooks/useGeolocation';
import { LAST_IDENTITY_STORAGE_KEY } from '@/lib/constants';
import { formatTimeId } from '@/lib/date/timeHelper';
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
  const [initialLoading, setInitialLoading] = useState(true);
  const [initialError, setInitialError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [position, setPosition] = useState('');
  const [actionType, setActionType] = useState<AttendanceActionType>('check_in');

  const [statusData, setStatusData] = useState<AttendanceStatusResponse | null>(
    null
  );
  const [statusLoading, setStatusLoading] = useState(false);

  const [justSubmitted, setJustSubmitted] = useState<{
    result: AttendanceSubmitResult;
    previewDataUrl: string;
  } | null>(null);

  const deviceHash = useDeviceHash();

  const fetchStatusByName = useCallback(async (nameValue: string) => {
    const cleanName = nameValue.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) {
      setStatusData(null);
      return;
    }

    setStatusLoading(true);
    try {
      const res = await fetch(
        `/api/attendance/status?fullName=${encodeURIComponent(cleanName)}`,
        { cache: 'no-store' }
      );
      const json = (await res.json()) as ApiResponse<AttendanceStatusResponse>;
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

      if (json.data.phase === 'needs_check_out') {
        setActionType('check_out');
      } else if (json.data.phase === 'needs_check_in') {
        setActionType('check_in');
      }
    } catch {
      // Abaikan error sementara saat mengetik; server tetap validasi saat submit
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
      void fetchStatusByName(cleanName);
    }, 450);

    return () => window.clearTimeout(timer);
  }, [fetchStatusByName, fullName, justSubmitted]);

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

  const isCompletedOrExcused =
    !justSubmitted &&
    statusData !== null &&
    (statusData.phase === 'completed' || statusData.phase === 'excused_or_sick');

  const geo = useGeolocation(
    settings?.office_lat ?? null,
    settings?.office_lng ?? null,
    settings?.radius_meters ?? null,
    !initialLoading && !initialError && !justSubmitted && !isCompletedOrExcused
  );

  const timezone = settings?.timezone ?? 'Asia/Makassar';

  const handleResetIdentity = () => {
    setFullName('');
    setPosition('');
    setActionType('check_in');
    setStatusData(null);
    setJustSubmitted(null);
    window.localStorage.removeItem(LAST_IDENTITY_STORAGE_KEY);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <InAppBrowserBanner />

      <header className="border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
              Absensi Live
            </p>
            <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg">
              {settings?.office_name ?? 'Sistem Absensi'}
            </h1>
          </div>
          <LiveClock serverNowIso={serverNow} timezone={timezone} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-lg flex-1 space-y-4 px-4 py-4">
        {initialLoading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8">
            <LoadingSpinner label="Menyiapkan halaman absensi..." />
          </div>
        ) : initialError ? (
          <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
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
          <div className="space-y-3">
            <AttendanceSuccessCard
              employee={justSubmitted.result.employee}
              log={justSubmitted.result.log}
              timezone={justSubmitted.result.timezone}
              workDurationMinutes={justSubmitted.result.workDurationMinutes}
              previewDataUrl={justSubmitted.previewDataUrl}
              justSubmittedAction={justSubmitted.result.actionType}
              onRefreshStatus={() => {
                setJustSubmitted(null);
                void fetchStatusByName(justSubmitted.result.employee.full_name);
              }}
            />
            <Button
              type="button"
              variant="ghost"
              onClick={handleResetIdentity}
              className="min-h-11 w-full text-xs text-slate-600"
            >
              Isi Nama Lain
            </Button>
          </div>
        ) : isCompletedOrExcused && statusData?.todayLog && statusData.employee ? (
          <div className="space-y-3">
            <AttendanceSuccessCard
              employee={statusData.employee}
              log={statusData.todayLog}
              timezone={statusData.settings.timezone}
              workDurationMinutes={statusData.workDurationMinutes}
              onRefreshStatus={() => void fetchStatusByName(fullName)}
            />
            <Button
              type="button"
              variant="outline"
              onClick={handleResetIdentity}
              className="min-h-11 w-full bg-white text-xs font-semibold"
            >
              Ganti Nama / Absen Anggota Lain
            </Button>
          </div>
        ) : (
          <>
            {/* Kartu 1: Jenis Absen + Input Nama & Jabatan */}
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setActionType('check_in')}
                  className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-all ${
                    actionType === 'check_in'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LogIn className="h-4 w-4" />
                  Absen Masuk
                </button>
                <button
                  type="button"
                  onClick={() => setActionType('check_out')}
                  className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-all ${
                    actionType === 'check_out'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LogOut className="h-4 w-4" />
                  Absen Pulang
                </button>
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="input-fullname"
                    className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                  >
                    <User className="h-3.5 w-3.5 text-indigo-600" />
                    Nama Lengkap <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="input-fullname"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => {
                      const nextValue = e.target.value;
                      setFullName(nextValue);
                      if (nextValue.trim().replace(/\s+/g, ' ').length < 2) {
                        setStatusData(null);
                      }
                    }}
                    placeholder="Contoh: Budi Santoso"
                    className="h-12 text-base"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="input-position"
                    className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                  >
                    <Briefcase className="h-3.5 w-3.5 text-indigo-600" />
                    Jabatan / Divisi <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="input-position"
                    type="text"
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    placeholder="Contoh: Staf Operasional"
                    className="h-12 text-base"
                    required
                  />
                </div>
              </div>

              {statusLoading && fullName.trim().length >= 2 && (
                <p className="text-xs text-slate-500">
                  Memeriksa status absensi hari ini...
                </p>
              )}

              {!statusLoading &&
                statusData?.phase === 'needs_check_out' &&
                statusData.todayLog && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-950">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      <span>
                        Sudah absen masuk pukul{' '}
                        <strong className="tabular-nums">
                          {formatTimeId(
                            statusData.todayLog.check_in_at,
                            statusData.settings.timezone
                          )}
                        </strong>
                      </span>
                    </div>
                    <CheckInStatusBadge status={statusData.todayLog.status} />
                  </div>
                )}
            </section>

            {/* Kartu 2: Lokasi GPS Otomatis (Wajib & Tidak Bisa Diketik) */}
            <GpsStatusBanner
              geo={geo}
              officeName={settings?.office_name ?? 'Lokasi Utama'}
              radiusMeters={settings?.radius_meters ?? 100}
            />

            {/* Kartu 3: Kamera Langsung + Ringkasan Wajib + Tombol Kumpul Sticky */}
            <CameraAutoCapture
              fullName={fullName}
              position={position}
              actionType={actionType}
              geo={geo}
              deviceHash={deviceHash}
              timezone={timezone}
              requirePin={settings?.require_pin ?? false}
              onSuccess={(result, previewDataUrl) => {
                setJustSubmitted({ result, previewDataUrl });
              }}
            />
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-4">
        <div className="mx-auto flex max-w-lg items-center justify-center text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
            Verifikasi Kamera Live &amp; GPS Server
          </span>
        </div>
      </footer>
    </div>
  );
}
