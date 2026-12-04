'use client';

import { useCallback, useEffect, useState } from 'react';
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

const STATUS_OPTIONS = [
  { value: 'all', label: 'Semua' },
  { value: 'complete', label: 'Lengkap' },
  { value: 'check_in_only', label: 'Masuk Saja' },
  { value: 'check_out_only', label: 'Pulang Saja' },
  { value: 'absent', label: 'Belum Absen' },
] as const;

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

  const [data, setData] = useState<LogsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const fetchLogs = useCallback(
    async (dateVal: string, searchVal: string, statusVal: string) => {
      setLoading(true);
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
          setError(json.error ?? 'Gagal memuat data log absensi.');
          return;
        }

        setData(json.data);
        if (!dateVal) {
          setSelectedDate(json.data.date);
          setExportFrom(json.data.date);
          setExportTo(json.data.date);
        }
      } catch {
        setError('Gagal terhubung ke server.');
      } finally {
        setLoading(false);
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

  const selectedStatusLabel =
    STATUS_OPTIONS.find((opt) => opt.value === statusFilter)?.label ?? 'Semua';

  const fallbackTz = data?.defaultTimezone ?? 'Asia/Makassar';
  const activeDateStr = selectedDate || data?.date || '';
  const activeDateLabel = activeDateStr
    ? formatDateId(`${activeDateStr}T12:00:00Z`, 'UTC')
    : 'Memuat tanggal...';

  const handlePreviewPhoto = (
    row: DailyAttendanceRow,
    tab: 'check_in' | 'check_out'
  ) => {
    if (!row.log) return;
    setPreviewState({ row, initialTab: tab });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-stone-500 uppercase">
            <Calendar className="h-3.5 w-3.5" />
            {activeDateLabel}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
            Rekap Absensi Harian
          </h1>
          <p className="mt-1 text-xs text-stone-600 sm:text-sm">
            Masuk 08:30–09:00 &amp; Pulang mulai 17:00 • Zona waktu otomatis per
            lokasi GPS anggota.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={sendingTelegram}
            onClick={() => void handleSendTelegram()}
            className="h-10 border-[#DCD6CA] bg-white px-3.5 text-stone-800 hover:bg-[#FAF6EE]"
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
            className="h-10 bg-[#181715] px-4 text-stone-50 hover:bg-stone-800"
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

      {data && (
        <StatsCards
          stats={data.stats}
          activeFilter={statusFilter}
          onSelectFilter={setStatusFilter}
        />
      )}

      <div className="flex flex-col gap-3 rounded-2xl border border-[#E5E0D5] bg-white p-3.5 shadow-xs">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={!activeDateStr}
              onClick={() => setSelectedDate(shiftIsoDate(activeDateStr, -1))}
              title="Hari sebelumnya"
              aria-label="Hari sebelumnya"
              className="h-9 w-9 border-[#DCD6CA] bg-[#FAF8F4] text-stone-700 hover:bg-stone-200/60"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Input
              id="filter-date"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="h-9 w-auto border-[#DCD6CA] bg-[#FAF8F4]"
              aria-label="Pilih tanggal"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={!activeDateStr}
              onClick={() => setSelectedDate(shiftIsoDate(activeDateStr, 1))}
              title="Hari berikutnya"
              aria-label="Hari berikutnya"
              className="h-9 w-9 border-[#DCD6CA] bg-[#FAF8F4] text-stone-700 hover:bg-stone-200/60"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedDate('')}
              className="h-9 border-[#DCD6CA] bg-[#FAF8F4] px-3 text-xs font-medium text-stone-700 hover:bg-stone-200/60"
            >
              Hari Ini
            </Button>
          </div>

          <div className="flex flex-1 items-center gap-2 lg:max-w-md">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau jabatan..."
                className="h-9 border-[#DCD6CA] bg-[#FAF8F4] pl-9"
              />
            </div>

            <div className="sm:hidden">
              <Select
                value={statusFilter}
                onValueChange={(val) => {
                  if (val) setStatusFilter(val);
                }}
              >
                <SelectTrigger className="h-9 w-36 border-[#DCD6CA] bg-[#FAF8F4]">
                  <SelectValue>{selectedStatusLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => void fetchLogs(selectedDate, search, statusFilter)}
              title="Muat ulang data"
              aria-label="Muat ulang data"
              className="h-9 w-9 shrink-0 border-[#DCD6CA] bg-[#FAF8F4] text-stone-700 hover:bg-stone-200/60"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>

        <div className="hidden items-center gap-1.5 border-t border-[#F0ECE3] pt-2.5 sm:flex">
          <span className="mr-1 text-[11px] font-medium text-stone-500">
            Filter:
          </span>
          {STATUS_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#181715] text-stone-50'
                    : 'bg-[#FAF8F4] text-stone-600 ring-1 ring-[#E5E0D5] hover:bg-[#ECE8DF]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="rounded-2xl border border-[#E5E0D5] bg-white p-10">
          <LoadingSpinner label="Memuat data absensi..." />
        </div>
      ) : data ? (
        <AttendanceTable
          rows={data.rows}
          fallbackTimezone={fallbackTz}
          onPreviewPhoto={handlePreviewPhoto}
        />
      ) : null}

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
        <DialogContent className="border-[#E5E0D5] bg-[#FDFCFA] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-stone-900">
              Unduh Rekap Absensi (CSV)
            </DialogTitle>
            <DialogDescription className="text-stone-600">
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
              className="bg-[#181715] text-stone-50 hover:bg-stone-800"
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
