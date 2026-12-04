'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Send,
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
import { StatsCards } from '@/features/admin/components/StatsCards';
import { useRealtimeAttendance } from '@/features/admin/hooks/useRealtimeAttendance';
import { formatDateId } from '@/lib/date/timeHelper';
import type {
  AdminDailyStats,
  ApiResponse,
  AttendanceLogWithEmployee,
  DailyAttendanceRow,
} from '@/types/attendance';

interface LogsPayload {
  date: string;
  defaultTimezone: string;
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

function formatClockHhMmSs(timezone: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .format(new Date())
    .replaceAll('.', ':');
}

export function AdminDashboardClient() {
  const [selectedDate, setSelectedDate] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [data, setData] = useState<LogsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string | null>(null);
  const [recentlyUpdatedIds, setRecentlyUpdatedIds] = useState<Set<string>>(
    () => new Set()
  );

  const [sendingTelegram, setSendingTelegram] = useState(false);
  const [telegramNotice, setTelegramNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const [previewState, setPreviewState] = useState<{
    row: DailyAttendanceRow;
    initialTab: 'check_in' | 'check_out';
  } | null>(null);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState('');

  const previousVersionsRef = useRef<Map<string, string>>(new Map());
  const highlightTimeoutRef = useRef<number | null>(null);

  const fetchLogs = useCallback(
    async (
      dateVal: string,
      searchVal: string,
      statusVal: string,
      options?: { silent?: boolean }
    ) => {
      const silent = options?.silent ?? false;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const params = new URLSearchParams();
        if (dateVal) params.set('date', dateVal);
        if (searchVal.trim()) params.set('search', searchVal.trim());
        if (statusVal) params.set('status', statusVal);

        const res = await fetch(`/api/admin/logs?${params.toString()}`, {
          cache: 'no-store',
        });
        const json = (await res.json()) as ApiResponse<LogsPayload>;

        if (!res.ok || !json.success || !json.data) {
          if (!silent) {
            setError(json.error ?? 'Gagal memuat data log absensi.');
          }
          return;
        }

        const payload = json.data;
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
        setLastSyncedLabel(formatClockHhMmSs(payload.defaultTimezone));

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
        if (!silent) {
          setError('Gagal terhubung ke server.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchLogs(selectedDate, search, statusFilter);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [fetchLogs, selectedDate, search, statusFilter]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current !== null) {
        window.clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  const handleRealtimeChange = useCallback(() => {
    void fetchLogs(selectedDate, search, statusFilter, { silent: true });
  }, [fetchLogs, selectedDate, search, statusFilter]);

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

  const handleSendTelegram = async () => {
    setSendingTelegram(true);
    setTelegramNotice(null);
    try {
      const targetDate = selectedDate || data?.date || undefined;
      const res = await fetch('/api/admin/telegram/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(targetDate ? { date: targetDate } : {}),
      });
      const json = (await res.json()) as ApiResponse<{
        date: string;
        sentCount: number;
      }>;
      if (!res.ok || !json.success || !json.data) {
        setTelegramNotice({
          kind: 'error',
          text: json.error ?? 'Gagal mengirim ringkasan ke Telegram HR.',
        });
        return;
      }
      setTelegramNotice({
        kind: 'success',
        text: `Ringkasan tanggal ${json.data.date} berhasil dikirim ke ${json.data.sentCount} tujuan Telegram HR.`,
      });
    } catch {
      setTelegramNotice({
        kind: 'error',
        text: 'Gagal menghubungi server untuk mengirim pesan Telegram.',
      });
    } finally {
      setSendingTelegram(false);
    }
  };

  const fallbackTz = data?.defaultTimezone ?? 'Asia/Makassar';
  const activeDateStr = selectedDate || data?.date || '';
  const activeDateLabel = activeDateStr
    ? formatDateId(`${activeDateStr}T12:00:00Z`, 'UTC')
    : 'Memuat tanggal...';

  const filterTabs = [
    {
      value: 'all',
      label: 'Semua',
      count: data?.stats.totalActiveEmployees ?? 0,
    },
    {
      value: 'complete',
      label: 'Lengkap',
      count: data?.stats.completeCount ?? 0,
    },
    {
      value: 'check_in_only',
      label: 'Masuk Saja',
      count: data?.stats.checkInOnlyCount ?? 0,
    },
    ...(data && data.stats.checkOutOnlyCount > 0
      ? [
          {
            value: 'check_out_only',
            label: 'Pulang Saja',
            count: data.stats.checkOutOnlyCount,
          },
        ]
      : []),
    {
      value: 'absent',
      label: 'Belum Absen',
      count: data?.stats.absentCount ?? 0,
    },
  ];

  const selectedStatusLabel =
    filterTabs.find((opt) => opt.value === statusFilter)?.label ?? 'Semua';

  const handlePreviewPhoto = (
    row: DailyAttendanceRow,
    tab: 'check_in' | 'check_out'
  ) => {
    if (!row.log) return;
    setPreviewState({ row, initialTab: tab });
  };

  return (
    <div className="space-y-6">
      {/* Page Header Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-950">
              Rekap Kehadiran
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                connectionState === 'live'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-zinc-200 bg-white text-zinc-600'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connectionState === 'live'
                    ? 'animate-pulse bg-emerald-500'
                    : 'bg-zinc-400'
                }`}
              />
              {connectionState === 'live'
                ? 'Live'
                : connectionState === 'connecting'
                  ? 'Menghubungkan'
                  : 'Sinkron Otomatis'}
              {lastSyncedLabel && (
                <span className="font-mono font-normal opacity-75">
                  • {lastSyncedLabel}
                </span>
              )}
            </span>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 sm:text-sm">
            <Calendar className="h-3.5 w-3.5 text-zinc-400" />
            <span>{activeDateLabel}</span>
            <span className="text-zinc-300">•</span>
            <span>Masuk 08:30–09:00 &amp; Pulang ≥ 17:00</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={sendingTelegram}
            onClick={() => void handleSendTelegram()}
            className="h-10 border-zinc-200 bg-white px-3.5 text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
          >
            {sendingTelegram ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-1.5 h-4 w-4" />
            )}
            Kirim Telegram
          </Button>

          <Button
            type="button"
            onClick={() => {
              const fallback = selectedDate || data?.date || '';
              setExportFrom(fallback);
              setExportTo(fallback);
              setExportOpen(true);
            }}
            className="h-10 bg-zinc-950 px-4 text-white hover:bg-zinc-800"
          >
            <Download className="mr-1.5 h-4 w-4" />
            Unduh CSV
          </Button>
        </div>
      </div>

      {telegramNotice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            telegramNotice.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-200 bg-amber-50 text-amber-950'
          }`}
        >
          <span>{telegramNotice.text}</span>
          <button
            type="button"
            onClick={() => setTelegramNotice(null)}
            className="shrink-0 font-semibold underline-offset-2 hover:underline"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Miller's Law 4-Card KPI Summary */}
      {data && (
        <StatsCards
          stats={data.stats}
          activeFilter={statusFilter}
          onSelectFilter={setStatusFilter}
        />
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          {error}
        </div>
      )}

      {/* Integrated Table Card (Single Unified Toolbar + Table) */}
      <div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="flex flex-col gap-3 border-b border-zinc-200/80 p-3.5 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Segmented Filter Tabs (Desktop) + Select (Mobile) */}
          <div className="flex items-center gap-2">
            <div className="hidden flex-wrap items-center gap-1 rounded-xl bg-zinc-100/80 p-1 sm:inline-flex">
              {filterTabs.map((tab) => {
                const active = statusFilter === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => setStatusFilter(tab.value)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                      active
                        ? 'bg-white text-zinc-950 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-950'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {data && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
                          active
                            ? 'bg-zinc-900 text-white'
                            : 'bg-zinc-200/70 text-zinc-600'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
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
                <SelectTrigger className="h-9 w-full border-zinc-200 bg-zinc-50">
                  <SelectValue>{selectedStatusLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {filterTabs.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label} {data ? `(${opt.count})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Right Utility Controls: Date Stepper + Search + Refresh */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50/70">
              <button
                type="button"
                disabled={!activeDateStr}
                onClick={() => setSelectedDate(shiftIsoDate(activeDateStr, -1))}
                title="Hari sebelumnya"
                aria-label="Hari sebelumnya"
                className="flex h-9 w-8 items-center justify-center text-zinc-600 transition-colors hover:bg-zinc-200/60 hover:text-zinc-950 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                id="filter-date"
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                aria-label="Pilih tanggal"
                className="h-9 border-x border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-900 focus:outline-none"
              />
              <button
                type="button"
                disabled={!activeDateStr}
                onClick={() => setSelectedDate(shiftIsoDate(activeDateStr, 1))}
                title="Hari berikutnya"
                aria-label="Hari berikutnya"
                className="flex h-9 w-8 items-center justify-center text-zinc-600 transition-colors hover:bg-zinc-200/60 hover:text-zinc-950 disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedDate('')}
              className="h-9 border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Hari Ini
            </Button>

            <div className="relative min-w-[180px] flex-1 sm:w-52 sm:flex-none">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama / jabatan..."
                className="h-9 border-zinc-200 bg-zinc-50/70 pl-8 text-xs focus:bg-white"
              />
            </div>

            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() =>
                void fetchLogs(selectedDate, search, statusFilter, {
                  silent: Boolean(data),
                })
              }
              title="Muat ulang data"
              aria-label="Muat ulang data"
              className="h-9 w-9 shrink-0 border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading || refreshing ? 'animate-spin' : ''}`}
              />
            </Button>
          </div>
        </div>

        {loading && !data ? (
          <div className="p-12">
            <LoadingSpinner label="Memuat data absensi..." />
          </div>
        ) : data ? (
          <AttendanceTable
            rows={data.rows}
            fallbackTimezone={fallbackTz}
            recentlyUpdatedIds={recentlyUpdatedIds}
            onPreviewPhoto={handlePreviewPhoto}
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
        onOpenChange={(open) => {
          if (!open) setPreviewState(null);
        }}
      />

      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-zinc-950">
              Unduh Rekap Absensi (CSV)
            </DialogTitle>
            <DialogDescription className="text-zinc-500">
              Pilih rentang tanggal laporan (maksimal 93 hari). Jam per baris
              otomatis mengikuti lokasi GPS masing-masing.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="export-from">Dari Tanggal</Label>
              <Input
                id="export-from"
                type="date"
                value={exportFrom}
                onChange={(e) => setExportFrom(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="export-to">Sampai Tanggal</Label>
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
              className="bg-zinc-950 text-white hover:bg-zinc-800"
            >
              <Download className="mr-1.5 h-4 w-4" />
              Unduh CSV
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
