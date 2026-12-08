'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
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
import { AttendanceTable } from '@/features/admin/components/AttendanceTable';
import { PhotoPreviewModal } from '@/features/admin/components/PhotoPreviewModal';
import { QuickAddAccountModal } from '@/features/admin/components/QuickAddAccountModal';
import { QuickAddLocationModal } from '@/features/admin/components/QuickAddLocationModal';
import { StatsCards } from '@/features/admin/components/StatsCards';
import { useRealtimeAttendance } from '@/features/admin/hooks/useRealtimeAttendance';
import { formatDateId } from '@/lib/date/timeHelper';
import type {
  AdminDailyStats,
  AdminOfficeFilterOption,
  ApiResponse,
  AttendanceLogWithEmployee,
  DailyAttendanceRow,
} from '@/types/attendance';

interface LogsPayload {
  date: string;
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

  const filterTabs = [
    {
      value: 'all',
      label: `Semua (${data?.stats.totalActiveEmployees ?? 0})`,
    },
    { value: 'late', label: `Terlambat (${data?.stats.lateCount ?? 0})` },
    { value: 'complete', label: 'Lengkap' },
    { value: 'check_in_only', label: 'Sudah Masuk' },
    ...(data && data.stats.checkOutOnlyCount > 0
      ? [{ value: 'check_out_only', label: 'Pulang Saja' }]
      : []),
    { value: 'absent', label: 'Belum Absen' },
  ];

  const selectedStatusLabel =
    filterTabs.find((opt) => opt.value === statusFilter)?.label ?? 'Semua';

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

  const handleResetCheckOut = async (logId: string) => {
    try {
      const res = await fetch('/api/admin/logs/reset-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ logId }),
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
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-heading text-2xl font-bold tracking-[-0.02em] text-zinc-950">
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
          {activeDateLabel && (
            <p className="mt-0.5 text-xs text-zinc-500">{activeDateLabel}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setActionNotice(null);
              setAddLocationOpen(true);
            }}
            className="h-9 rounded-lg border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
          >
            <MapPin className="mr-1.5 h-3.5 w-3.5 text-zinc-500" />
            + Lokasi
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
            <UserPlus className="mr-1.5 h-3.5 w-3.5 text-zinc-500" />
            + Akun
          </Button>
          <Button
            type="button"
            onClick={() => {
              const fallback = selectedDate || data?.date || '';
              setExportFrom(fallback);
              setExportTo(fallback);
              setExportOpen(true);
            }}
            className="h-9 rounded-lg bg-[#18181B] px-3.5 text-xs font-semibold text-white hover:bg-zinc-800"
          >
            <Download className="mr-1.5 h-3.5 w-3.5" />
            Unduh CSV
          </Button>
        </div>
      </div>

      {/* KPI Card Grid */}
      {data && (
        <StatsCards
          stats={data.stats}
          activeFilter={statusFilter}
          onSelectFilter={setStatusFilter}
        />
      )}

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

      {/* Unified 2-Zone Filter & Search Toolbar + Table Card */}
      <div className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="space-y-3 border-b border-zinc-200/80 p-4">
          {/* Row 1: Office Pills + Date Stepper */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {data?.offices && data.offices.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOfficeFilter('all')}
                  className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                    officeFilter === 'all'
                      ? 'bg-[#18181B] text-white'
                      : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/80'
                  }`}
                >
                  Semua Kantor (
                  {data.offices.reduce((sum, opt) => sum + opt.totalCount, 0)})
                </button>
                {data.offices.map((officeOpt) => {
                  const active = officeFilter === officeOpt.id;
                  return (
                    <button
                      key={officeOpt.id}
                      type="button"
                      onClick={() => setOfficeFilter(officeOpt.id)}
                      className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#18181B] text-white'
                          : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/80'
                      }`}
                    >
                      {officeOpt.name} ({officeOpt.presentCount}/
                      {officeOpt.totalCount})
                    </button>
                  );
                })}
              </div>
            ) : (
              <div />
            )}

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex h-9 items-center overflow-hidden rounded-lg border border-zinc-200 bg-white">
                <button
                  type="button"
                  disabled={!activeDateStr}
                  onClick={() =>
                    setSelectedDate(shiftIsoDate(activeDateStr, -1))
                  }
                  title="Hari sebelumnya"
                  aria-label="Hari sebelumnya"
                  className="flex h-9 w-8 items-center justify-center text-zinc-500 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <input
                  id="filter-date"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  aria-label="Pilih tanggal"
                  className="h-9 border-x border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-900 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
                />
                <button
                  type="button"
                  disabled={!activeDateStr}
                  onClick={() =>
                    setSelectedDate(shiftIsoDate(activeDateStr, 1))
                  }
                  title="Hari berikutnya"
                  aria-label="Hari berikutnya"
                  className="flex h-9 w-8 items-center justify-center text-zinc-500 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedDate('')}
                className="h-9 border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Hari Ini
              </Button>
            </div>
          </div>

          {/* Row 2: Status Filter Tabs/Select + Search + Refresh */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-1 rounded-lg bg-zinc-100/80 p-1 sm:inline-flex">
                {filterTabs.map((tab) => {
                  const active = statusFilter === tab.value;
                  return (
                    <button
                      key={tab.value}
                      type="button"
                      onClick={() => setStatusFilter(tab.value)}
                      className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-white font-semibold text-zinc-950 shadow-xs'
                          : 'text-zinc-600 hover:text-zinc-950'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="w-full sm:hidden">
                <Select
                  value={statusFilter}
                  onValueChange={(val) => {
                    if (val) setStatusFilter(val);
                  }}
                >
                  <SelectTrigger
                    aria-label="Filter status"
                    className="h-9 w-full border-zinc-200 bg-white"
                  >
                    <SelectValue>{selectedStatusLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {filterTabs.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative min-w-[170px] flex-1 sm:w-56 sm:flex-none">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama atau jabatan..."
                  aria-label="Cari nama atau jabatan"
                  className="h-9 border-zinc-200 bg-white pl-8 text-xs"
                />
              </div>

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
                className="h-9 w-9 shrink-0 border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50 hover:text-zinc-950"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading || refreshing ? 'animate-spin' : ''}`}
                />
              </Button>
            </div>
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
                  Catatan (Opsional)
                </Label>
                <Input
                  id="manual-checkin-note"
                  type="text"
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
