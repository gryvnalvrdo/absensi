'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { LatenessBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SegmentedTabs, type SegmentedTabItem } from '@/components/ui/segmented-tabs';
import { AttendanceTable } from '@/features/admin/components/AttendanceTable';
import { PhotoPreviewModal } from '@/features/admin/components/PhotoPreviewModal';
import { QuickAddAccountModal } from '@/features/admin/components/QuickAddAccountModal';
import { QuickAddLocationModal } from '@/features/admin/components/QuickAddLocationModal';
import { useRealtimeAttendance } from '@/features/admin/hooks/useRealtimeAttendance';
import { parseClockToSeconds } from '@/lib/attendance/policyConfig';
import { formatLateMinutes, recordedCutoff } from '@/lib/attendance/recordedLateness';
import {
  formatDateId,
  formatShortDateId,
  formatTimeId,
} from '@/lib/date/timeHelper';
import type {
  AdminDailyStats,
  AdminOfficeFilterOption,
  ApiResponse,
  AttendanceLogWithEmployee,
  DailyAttendanceRow,
} from '@/types/attendance';

interface LogsPayload {
  date: string;
  todayDate?: string;
  defaultTimezone: string;
  holiday?: { date: string; name: string } | null;
  selectedOffice?: string;
  offices?: AdminOfficeFilterOption[];
  stats: AdminDailyStats;
  rows: DailyAttendanceRow[];
}

function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map((v) => Number.parseInt(v, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return dateStr;
  }
  const dt = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]! + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function AdminDashboardClient() {
  const [selectedDate, setSelectedDate] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [officeFilter, setOfficeFilter] = useState('all');

  const [data, setData] = useState<LogsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recentlyUpdatedIds, setRecentlyUpdatedIds] = useState<Set<string>>(
    () => new Set()
  );

  const [previewState, setPreviewState] = useState<{
    row: DailyAttendanceRow;
    initialTab: 'check_in' | 'check_out';
  } | null>(null);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState('');

  const [addLocationOpen, setAddLocationOpen] = useState(false);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [manualTarget, setManualTarget] = useState<DailyAttendanceRow | null>(
    null
  );
  const [manualTime, setManualTime] = useState('09:00');
  const [manualNote, setManualNote] = useState('');
  const [manualSubmitting, setManualSubmitting] = useState(false);

  const [overrideTarget, setOverrideTarget] =
    useState<DailyAttendanceRow | null>(null);
  const [overrideCheckInTime, setOverrideCheckInTime] = useState('09:00');
  const [overrideCheckOutTime, setOverrideCheckOutTime] = useState('');
  const [overrideNote, setOverrideNote] = useState('');
  const [overrideSubmitting, setOverrideSubmitting] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const previousVersionsRef = useRef<Map<string, string>>(new Map());
  const highlightTimeoutRef = useRef<number | null>(null);
  // `${tanggal}|${status}` dari data yang sedang tampil, untuk melewati fetch ganda.
  const lastQueryKeyRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);

  const fetchLogs = useCallback(
    async (
      dateVal: string,
      statusVal: string,
      officeVal: string,
      options?: { silent?: boolean }
    ) => {
      const silent = options?.silent ?? false;
      const requestId = ++requestSeqRef.current;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const params = new URLSearchParams();
        if (dateVal) params.set('date', dateVal);
        if (statusVal) params.set('status', statusVal);
        if (officeVal && officeVal !== 'all') params.set('office', officeVal);

        const res = await fetch(`/api/admin/logs?${params.toString()}`, {
          cache: 'no-store',
        });
        const json = (await res.json()) as ApiResponse<LogsPayload>;
        // Abaikan respons lama bila sudah ada permintaan yang lebih baru.
        if (requestId !== requestSeqRef.current) return;

        if (!res.ok || !json.success || !json.data) {
          if (!silent) {
            setError(json.error ?? 'Gagal memuat data.');
          }
          return;
        }

        const payload = json.data;
        const resolvedOffice = payload.selectedOffice ?? officeVal;
        lastQueryKeyRef.current = `${payload.date}|${statusVal}|${resolvedOffice}`;
        const nextVersions = new Map<string, string>();
        const changedIds: string[] = [];

        for (const row of payload.rows) {
          const sig = row.log
            ? `${row.log.updated_at}|${row.completion_status}`
            : 'absent';
          nextVersions.set(row.employee.id, sig);

          if (silent && previousVersionsRef.current.size > 0) {
            const prevSig = previousVersionsRef.current.get(row.employee.id);
            if (prevSig !== undefined && prevSig !== sig) {
              changedIds.push(row.employee.id);
            } else if (prevSig === undefined && row.log) {
              changedIds.push(row.employee.id);
            }
          }
        }
        previousVersionsRef.current = nextVersions;

        if (changedIds.length > 0) {
          setRecentlyUpdatedIds(new Set(changedIds));
          if (highlightTimeoutRef.current !== null) {
            window.clearTimeout(highlightTimeoutRef.current);
          }
          highlightTimeoutRef.current = window.setTimeout(() => {
            setRecentlyUpdatedIds(new Set());
          }, 8_000);
        }

        setData(payload);

        setPreviewState((prev) => {
          if (!prev) return null;
          const updatedRow = payload.rows.find(
            (r) => r.employee.id === prev.row.employee.id
          );
          return updatedRow ? { ...prev, row: updatedRow } : prev;
        });

        if (!dateVal) {
          setSelectedDate(payload.date);
          setExportFrom(payload.date);
          setExportTo(payload.date);
        }
      } catch {
        if (requestId === requestSeqRef.current && !silent) {
          setError('Gagal terhubung ke server.');
        }
      } finally {
        if (requestId === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  // Pencarian difilter di klien; fetch ulang hanya saat tanggal/status berubah.
  // Setelah muat awal, tanggal dari server disimpan ke selectedDate; kunci yang
  // sama dengan data yang sedang tampil membuat efek ini tidak fetch dua kali.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (
        lastQueryKeyRef.current ===
        `${selectedDate}|${statusFilter}|${officeFilter}`
      ) {
        // Data yang tampil sudah sesuai; batalkan respons permintaan lain
        // yang masih berjalan agar tidak menimpa tampilan ini.
        requestSeqRef.current += 1;
        setLoading(false);
        setRefreshing(false);
        return;
      }
      void fetchLogs(selectedDate, statusFilter, officeFilter);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [fetchLogs, officeFilter, selectedDate, statusFilter]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current !== null) {
        window.clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  const handleRealtimeChange = useCallback(() => {
    void fetchLogs(selectedDate, statusFilter, officeFilter, { silent: true });
  }, [fetchLogs, officeFilter, selectedDate, statusFilter]);

  const activeDateForRealtime = selectedDate || data?.date || '';
  const { connectionState } = useRealtimeAttendance({
    activeDate: activeDateForRealtime,
    enabled: true,
    onChangeDetected: handleRealtimeChange,
  });

  const handleDownloadCsv = () => {
    const from = exportFrom || selectedDate;
    const to = exportTo || from;
    const url = `/api/admin/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = `rekap-absensi-${from}-sd-${to}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setExportOpen(false);
  };

  const fallbackTz = data?.defaultTimezone ?? 'Asia/Makassar';
  const activeDateStr = selectedDate || data?.date || '';
  const activeDateLabel = activeDateStr
    ? formatDateId(`${activeDateStr}T12:00:00Z`, 'UTC')
    : '';

  const attendedCount = data
    ? data.stats.completeCount +
      data.stats.checkInOnlyCount +
      data.stats.checkOutOnlyCount
    : 0;
  const totalRowsInScope = data ? attendedCount + data.stats.absentCount : 0;
  const attendancePct =
    data && data.stats.totalActiveEmployees > 0
      ? Math.round((attendedCount / data.stats.totalActiveEmployees) * 100)
      : 0;

  const lateAfterTime = recordedCutoff(overrideTarget?.log?.check_in_late_after ?? null);
  const hasCheckOutOnly = Boolean(data && data.stats.checkOutOnlyCount > 0);
  const filterTabs: SegmentedTabItem<string>[] = [
    {
      value: 'all',
      label: 'Semua',
      count: totalRowsInScope,
      mobileSpanFull: !hasCheckOutOnly,
    },
    { value: 'complete', label: 'Lengkap', count: data?.stats.completeCount ?? 0 },
    {
      value: 'check_in_only',
      label: 'Belum Pulang',
      count: data?.stats.checkInOnlyCount ?? 0,
    },
    { value: 'late', label: 'Terlambat', count: data?.stats.lateCount ?? 0 },
    ...(hasCheckOutOnly
      ? [
          {
            value: 'check_out_only',
            label: 'Pulang Saja',
            count: data!.stats.checkOutOnlyCount,
          },
        ]
      : []),
    { value: 'absent', label: 'Belum Absen', count: data?.stats.absentCount ?? 0 },
  ];

  const totalOfficePresent =
    data?.offices?.reduce((sum, opt) => sum + opt.presentCount, 0) ?? 0;
  const totalOfficeTotal =
    data?.offices?.reduce((sum, opt) => sum + opt.totalCount, 0) ?? 0;
  const selectedOfficeObj = data?.offices?.find((o) => o.id === officeFilter);
  const selectedOfficeLabel = selectedOfficeObj
    ? `${selectedOfficeObj.name} (${selectedOfficeObj.presentCount}/${selectedOfficeObj.totalCount})`
    : `Semua Kantor (${totalOfficePresent}/${totalOfficeTotal})`;
  const selectedOfficeMobileLabel = selectedOfficeObj
    ? selectedOfficeObj.name
    : 'Semua Kantor';

  const selectedStatusTab =
    filterTabs.find((tab) => tab.value === statusFilter) ?? filterTabs[0]!;
  const selectedStatusLabel = `${selectedStatusTab.label} (${selectedStatusTab.count ?? 0})`;
  const isViewingToday = Boolean(
    !activeDateStr || (data?.todayDate && activeDateStr === data.todayDate)
  );

  const visibleRows = useMemo(() => {
    const rows = data?.rows ?? [];
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter(
      (row) =>
        row.employee.full_name.toLowerCase().includes(query) ||
        row.employee.position.toLowerCase().includes(query)
    );
  }, [data, search]);

  const handleResetCheckOut = async (logId: string, reason: string) => {
    try {
      const res = await fetch('/api/admin/logs/reset-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ logId, reason }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(json?.error ?? 'Gagal reset absen pulang.');
        return;
      }
      setPreviewState(null);
      await fetchLogs(selectedDate, statusFilter, officeFilter, {
        silent: true,
      });
    } catch {
      setError('Gagal terhubung ke server.');
    }
  };

  const handlePreviewPhoto = (
    row: DailyAttendanceRow,
    tab: 'check_in' | 'check_out'
  ) => {
    if (!row.log) return;
    setPreviewState({ row, initialTab: tab });
  };

  const handleOpenManualCheckIn = (row: DailyAttendanceRow) => {
    setManualTarget(row);
    setManualTime('09:00');
    setManualNote('');
  };

  const handleOpenOverrideTime = (row: DailyAttendanceRow) => {
    if (!row.log || row.completion_status === 'check_out_only') return;
    const inTz = row.check_in_timezone ?? fallbackTz;
    const outTz = row.check_out_timezone ?? inTz;
    const currentIn = formatTimeId(row.log.check_in_at, inTz, false);
    const currentOut = row.log.check_out_at
      ? formatTimeId(row.log.check_out_at, outTz, false)
      : '';
    setOverrideTarget(row);
    setOverrideCheckInTime(currentIn !== '-' ? currentIn : '');
    setOverrideCheckOutTime(currentOut !== '-' ? currentOut : '');
    setOverrideNote('');
    setOverrideError(null);
  };

  const handleSubmitOverrideTime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTarget?.log) return;
    setOverrideSubmitting(true);
    setOverrideError(null);
    setActionNotice(null);
    try {
      const res = await fetch('/api/admin/logs/override-time', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          logId: overrideTarget.log.id,
          checkInTime: overrideCheckInTime,
          checkOutTime: overrideTarget.log.check_out_at
            ? overrideCheckOutTime || undefined
            : undefined,
          adminNote: overrideNote.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        data?: { isLate?: boolean; lateMinutes?: number | null };
      } | null;
      if (!res.ok) {
        setOverrideError(json?.error ?? 'Gagal mengubah jam absensi.');
        return;
      }
      const empName = overrideTarget.employee.full_name;
      const newStatusLabel = json?.data?.isLate
        ? `Terlambat (${formatLateMinutes(json.data.lateMinutes)})`
        : 'Tepat Waktu';
      setOverrideTarget(null);
      setActionNotice(
        `Jam masuk ${empName} diubah menjadi ${overrideCheckInTime} (${newStatusLabel}).`
      );
      await fetchLogs(selectedDate, statusFilter, officeFilter, {
        silent: true,
      });
    } catch {
      setOverrideError('Gagal terhubung ke server.');
    } finally {
      setOverrideSubmitting(false);
    }
  };

  const overridePreview = useMemo(() => {
    const newSec = parseClockToSeconds(overrideCheckInTime);
    const cutoffSec = lateAfterTime ? parseClockToSeconds(lateAfterTime) : null;
    if (newSec === null || cutoffSec === null) return null;
    const lateMinutes = Math.floor((newSec - cutoffSec) / 60);
    if (lateMinutes >= 1) {
      return { isLate: true, lateMinutes };
    }
    return { isLate: false, lateMinutes: 0 };
  }, [lateAfterTime, overrideCheckInTime]);

  const handleSubmitManualCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTarget) return;
    setManualSubmitting(true);
    setError(null);
    try {
      const targetDate = selectedDate || data?.date || '';
      const res = await fetch('/api/admin/logs/manual-checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: manualTarget.employee.id,
          attendanceDate: targetDate || undefined,
          checkInTime: manualTime,
          adminNote: manualNote.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        setError(json?.error ?? 'Gagal mencatat absen masuk manual.');
        return;
      }
      setManualTarget(null);
      await fetchLogs(selectedDate, statusFilter, officeFilter, {
        silent: true,
      });
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setManualSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Clean Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl">
                Rekap Harian
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  connectionState === 'live'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-zinc-200 bg-white text-zinc-500'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connectionState === 'live'
                      ? 'animate-pulse bg-emerald-500'
                      : 'bg-zinc-400'
                  }`}
                />
                Live
              </span>
              {data?.holiday && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  <CalendarOff className="h-3 w-3" />
                  Libur: {data.holiday.name}
                </span>
              )}
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() =>
                void fetchLogs(selectedDate, statusFilter, officeFilter, {
                  silent: Boolean(data),
                })
              }
              title="Muat ulang"
              aria-label="Muat ulang"
              className="h-8 w-8 shrink-0 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 sm:hidden"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading || refreshing ? 'animate-spin' : ''}`}
              />
            </Button>
          </div>
          {(activeDateLabel || data) && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              {activeDateLabel && <span>{activeDateLabel}</span>}
              {data && (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700 ring-1 ring-emerald-200/80">
                  Hadir {attendedCount}/{data.stats.totalActiveEmployees} (
                  {attendancePct}%)
                </span>
              )}
            </div>
          )}
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setActionNotice(null);
              setAddLocationOpen(true);
            }}
            className="h-9 rounded-lg border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <MapPin className="mr-1.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <span className="truncate">+ Lokasi</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setActionNotice(null);
              setAddAccountOpen(true);
            }}
            className="h-9 rounded-lg border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <UserPlus className="mr-1.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <span className="truncate">+ Akun</span>
          </Button>
          <Button
            type="button"
            onClick={() => {
              const fallback = selectedDate || data?.date || '';
              setExportFrom(fallback);
              setExportTo(fallback);
              setExportOpen(true);
            }}
            className="hidden h-9 rounded-lg bg-[#18181B] px-3.5 text-xs font-semibold text-white hover:bg-zinc-800 sm:inline-flex"
          >
            <Download className="mr-1.5 h-3.5 w-3.5 shrink-0" />
            Unduh CSV
          </Button>
        </div>
      </div>

      {actionNotice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="shrink-0 font-semibold text-emerald-800 hover:text-emerald-950"
          >
            Tutup
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
          {error}
        </div>
      )}

      {/* Status Filter Tabs (Desktop & Tablet) */}
      <SegmentedTabs
        ariaLabel="Filter status absensi harian"
        fullWidth
        value={statusFilter}
        onChange={setStatusFilter}
        items={filterTabs}
        className="hidden sm:grid"
      />

      {/* Unified Single-Row Utility Bar + Table Card */}
      <div className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="flex flex-col gap-2 border-b border-zinc-200/80 p-3 sm:gap-2.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Search + Mobile Status Select + Office Select */}
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-[240px]">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau jabatan..."
                aria-label="Cari nama atau jabatan"
                className="h-9 border-zinc-200 bg-white pl-8 text-base sm:text-xs"
              />
            </div>

            <div className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-2 sm:contents">
              <div
                className={
                  data?.offices && data.offices.length > 0
                    ? 'sm:hidden'
                    : 'col-span-2 sm:hidden'
                }
              >
                <Select
                  value={statusFilter}
                  onValueChange={(val) => {
                    if (val) setStatusFilter(val);
                  }}
                >
                  <SelectTrigger
                    aria-label="Filter status absensi"
                    className="h-9 w-full border-zinc-200 bg-white text-xs"
                  >
                    <SelectValue>{selectedStatusLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {filterTabs.map((tab) => (
                      <SelectItem key={tab.value} value={tab.value}>
                        {tab.label} ({tab.count ?? 0})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {data?.offices && data.offices.length > 0 && (
                <Select
                  value={officeFilter}
                  onValueChange={(val) => {
                    if (val) setOfficeFilter(val);
                  }}
                >
                  <SelectTrigger
                    aria-label="Filter kantor"
                    className="h-9 w-full min-w-0 border-zinc-200 bg-white text-xs sm:w-auto sm:min-w-[210px] sm:max-w-[270px]"
                  >
                    <MapPin className="hidden size-3.5 shrink-0 text-zinc-400 sm:block" />
                    <SelectValue>
                      <span className="truncate sm:hidden">
                        {selectedOfficeMobileLabel}
                      </span>
                      <span className="hidden truncate sm:inline">
                        {selectedOfficeLabel}
                      </span>
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">
                      Semua Kantor ({totalOfficePresent}/{totalOfficeTotal})
                    </SelectItem>
                    {data.offices.map((opt) => (
                      <SelectItem key={opt.id} value={opt.id}>
                        {opt.name} ({opt.presentCount}/{opt.totalCount})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          {/* Right: Date Stepper + Hari Ini + Desktop Refresh */}
          <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
            <div className="flex h-9 min-w-0 flex-1 items-center overflow-hidden rounded-lg border border-zinc-200 bg-white sm:flex-none">
              <button
                type="button"
                disabled={!activeDateStr}
                onClick={() =>
                  setSelectedDate(shiftIsoDate(activeDateStr, -1))
                }
                title="Hari sebelumnya"
                aria-label="Hari sebelumnya"
                className="flex h-9 w-8 shrink-0 items-center justify-center text-zinc-500 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <div className="relative flex h-9 min-w-0 flex-1 items-center justify-center border-x border-zinc-200 bg-white px-2.5 sm:min-w-[136px] sm:flex-none">
                <span className="pointer-events-none inline-flex items-center gap-1.5 font-sans text-xs font-medium tabular-nums text-zinc-900">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span>
                    {activeDateStr
                      ? formatShortDateId(activeDateStr)
                      : 'Pilih tanggal'}
                  </span>
                </span>
                <input
                  id="filter-date"
                  type="date"
                  value={activeDateStr}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.();
                    } catch {
                      // Abaikan bila browser memblokir showPicker
                    }
                  }}
                  aria-label="Pilih tanggal"
                  className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0 outline-none"
                />
              </div>
              <button
                type="button"
                disabled={!activeDateStr}
                onClick={() =>
                  setSelectedDate(shiftIsoDate(activeDateStr, 1))
                }
                title="Hari berikutnya"
                aria-label="Hari berikutnya"
                className="flex h-9 w-8 shrink-0 items-center justify-center text-zinc-500 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedDate(data?.todayDate ?? '')}
              className={`h-9 shrink-0 border-zinc-200 bg-white px-3 text-xs font-medium whitespace-nowrap text-zinc-700 hover:bg-zinc-50 ${
                isViewingToday ? 'hidden sm:inline-flex' : 'inline-flex'
              }`}
            >
              Hari Ini
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() =>
                void fetchLogs(selectedDate, statusFilter, officeFilter, {
                  silent: Boolean(data),
                })
              }
              title="Muat ulang"
              aria-label="Muat ulang"
              className="hidden h-9 w-9 shrink-0 border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50 hover:text-zinc-950 sm:inline-flex"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading || refreshing ? 'animate-spin' : ''}`}
              />
            </Button>
          </div>
        </div>

        {loading && !data ? (
          <div className="p-12">
            <LoadingSpinner label="Memuat data..." />
          </div>
        ) : data ? (
          <AttendanceTable
            rows={visibleRows}
            fallbackTimezone={fallbackTz}
            recentlyUpdatedIds={recentlyUpdatedIds}
            onPreviewPhoto={handlePreviewPhoto}
            onManualCheckIn={handleOpenManualCheckIn}
            onOverrideTime={handleOpenOverrideTime}
          />
        ) : null}
      </div>

      <PhotoPreviewModal
        log={(previewState?.row.log as AttendanceLogWithEmployee | null) ?? null}
        initialTab={previewState?.initialTab ?? 'check_in'}
        checkInTimezone={previewState?.row.check_in_timezone ?? fallbackTz}
        checkOutTimezone={
          previewState?.row.check_out_timezone ??
          previewState?.row.check_in_timezone ??
          fallbackTz
        }
        open={Boolean(previewState?.row.log)}
        onResetCheckOut={handleResetCheckOut}
        onOverrideTime={
          previewState && previewState.row.completion_status !== 'check_out_only'
            ? () => {
                const targetRow = previewState.row;
                setPreviewState(null);
                handleOpenOverrideTime(targetRow);
              }
            : undefined
        }
        onOpenChange={(open) => {
          if (!open) setPreviewState(null);
        }}
      />

      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-zinc-950">Unduh Rekap CSV</DialogTitle>
            <DialogDescription className="text-zinc-500">
              Rentang tanggal maksimal 93 hari.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="export-from">Dari</Label>
              <Input
                id="export-from"
                type="date"
                value={exportFrom}
                onChange={(e) => setExportFrom(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="export-to">Sampai</Label>
              <Input
                id="export-to"
                type="date"
                value={exportTo}
                onChange={(e) => setExportTo(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setExportOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleDownloadCsv}
              className="bg-[#18181B] text-white hover:bg-zinc-800"
            >
              <Download className="mr-1.5 h-4 w-4" />
              Unduh CSV
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(manualTarget)}
        onOpenChange={(open) => {
          if (!open && !manualSubmitting) setManualTarget(null);
        }}
      >
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <form onSubmit={(e) => void handleSubmitManualCheckIn(e)}>
            <DialogHeader>
              <DialogTitle className="text-zinc-950">
                Absenkan Karyawan
              </DialogTitle>
              <DialogDescription className="text-zinc-500">
                Catat absen masuk tanpa foto untuk{' '}
                <strong className="text-zinc-900">
                  {manualTarget?.employee.full_name}
                </strong>{' '}
                (sudah melapor ke admin).
              </DialogDescription>
            </DialogHeader>
            <div className="my-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="manual-checkin-time" className="text-xs">
                  Jam Masuk
                </Label>
                <Input
                  id="manual-checkin-time"
                  type="time"
                  value={manualTime}
                  onChange={(e) => setManualTime(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="manual-checkin-note" className="text-xs">
                  Alasan koreksi (wajib)
                </Label>
                <Input
                  id="manual-checkin-note"
                  type="text"
                  required
                  minLength={3}
                  maxLength={300}
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Contoh: Sudah lapor WA ke HRD"
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={manualSubmitting}
                onClick={() => setManualTarget(null)}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={manualSubmitting}
                className="bg-[#18181B] text-white hover:bg-zinc-800"
              >
                {manualSubmitting ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <UserCheck className="mr-1.5 h-4 w-4" />
                    Simpan Absen
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(overrideTarget)}
        onOpenChange={(open) => {
          if (!open && !overrideSubmitting) {
            setOverrideTarget(null);
            setOverrideError(null);
          }
        }}
      >
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <form onSubmit={(e) => void handleSubmitOverrideTime(e)}>
            <DialogHeader>
              <DialogTitle className="text-zinc-950">
                Ubah Jam Absen
              </DialogTitle>
              <DialogDescription className="text-zinc-500">
                Sesuaikan jam tercatat untuk{' '}
                <strong className="text-zinc-900">
                  {overrideTarget?.employee.full_name}
                </strong>
                . {lateAfterTime ? 'Status dihitung ulang memakai batas waktu pada log ini.' :
                  'Batas waktu historis tidak diketahui. Status tercatat dipertahankan.'}
              </DialogDescription>
            </DialogHeader>

            {overrideTarget?.log && (
              <div className="my-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50 px-3 py-2 text-xs">
                  <span className="text-zinc-600">
                    Tercatat:{' '}
                    <strong className="tabular-nums text-zinc-950">
                      {formatTimeId(
                        overrideTarget.log.check_in_at,
                        overrideTarget.check_in_timezone ?? fallbackTz
                      )}
                    </strong>
                  </span>
                  {overrideTarget.log.is_late && (
                    <LatenessBadge
                      lateMinutes={overrideTarget.log.late_minutes}
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="override-checkin-time" className="text-xs">
                      Jam Masuk Baru
                    </Label>
                    {lateAfterTime && <button
                      type="button"
                      onClick={() => setOverrideCheckInTime(lateAfterTime)}
                      className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 hover:underline"
                    >
                      Set Tepat Waktu ({lateAfterTime})
                    </button>}
                  </div>
                  <Input
                    id="override-checkin-time"
                    type="time"
                    value={overrideCheckInTime}
                    onChange={(e) => setOverrideCheckInTime(e.target.value)}
                    required
                  />
                </div>

                {overridePreview && (
                  <div
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                      overridePreview.isLate
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    }`}
                  >
                    {overridePreview.isLate
                      ? `Status baru: Terlambat +${overridePreview.lateMinutes}m (> ${lateAfterTime})`
                      : `Status baru: Tepat Waktu (≤ ${lateAfterTime})`}
                  </div>
                )}

                {overrideTarget.log.check_out_at && (
                  <div className="space-y-1.5">
                    <Label htmlFor="override-checkout-time" className="text-xs">
                      Jam Pulang (Opsional)
                    </Label>
                    <Input
                      id="override-checkout-time"
                      type="time"
                      value={overrideCheckOutTime}
                      onChange={(e) => setOverrideCheckOutTime(e.target.value)}
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="override-note" className="text-xs">
                    Alasan koreksi (wajib)
                  </Label>
                  <Input
                    id="override-note"
                    type="text"
                    required
                    minLength={3}
                    maxLength={200}
                    value={overrideNote}
                    onChange={(e) => setOverrideNote(e.target.value)}
                    placeholder="Contoh: Kendala jaringan / izin terlambat"
                  />
                </div>

                {overrideError && (
                  <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-900">
                    {overrideError}
                  </p>
                )}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={overrideSubmitting}
                onClick={() => {
                  setOverrideTarget(null);
                  setOverrideError(null);
                }}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={overrideSubmitting}
                className="bg-[#18181B] text-white hover:bg-zinc-800"
              >
                {overrideSubmitting ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <Clock className="mr-1.5 h-4 w-4" />
                    Simpan Jam Baru
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <QuickAddLocationModal
        open={addLocationOpen}
        onOpenChange={setAddLocationOpen}
        onSaved={(locationName) =>
          setActionNotice(
            `Lokasi "${locationName}" berhasil ditambahkan ke daftar geofencing.`
          )
        }
      />

      <QuickAddAccountModal
        open={addAccountOpen}
        onOpenChange={setAddAccountOpen}
        defaultTab="employee"
        onSaved={(message, kind) => {
          setActionNotice(message);
          if (kind === 'employee') {
            void fetchLogs(selectedDate, statusFilter, officeFilter, {
              silent: true,
            });
          }
        }}
      />
    </div>
  );
}
