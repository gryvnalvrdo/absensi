'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, Search } from 'lucide-react';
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
  { value: 'all', label: 'Semua Anggota' },
  { value: 'complete', label: 'Lengkap' },
  { value: 'check_in_only', label: 'Masuk Saja' },
  { value: 'check_out_only', label: 'Pulang Saja' },
  { value: 'absent', label: 'Belum Absen' },
] as const;

export function AdminDashboardClient() {
  const [selectedDate, setSelectedDate] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [data, setData] = useState<LogsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const selectedStatusLabel =
    STATUS_OPTIONS.find((opt) => opt.value === statusFilter)?.label ??
    'Semua Anggota';

  const fallbackTz = data?.defaultTimezone ?? 'Asia/Makassar';

  const handlePreviewPhoto = (
    row: DailyAttendanceRow,
    tab: 'check_in' | 'check_out'
  ) => {
    if (!row.log) return;
    setPreviewState({ row, initialTab: tab });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            Rekap Absensi Harian
          </h1>
          <p className="mt-0.5 text-sm text-stone-600">
            Jam masuk &amp; pulang otomatis mengikuti zona waktu lokasi GPS
            masing-masing.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            const fallback = selectedDate || data?.date || '';
            setExportFrom(fallback);
            setExportTo(fallback);
            setExportOpen(true);
          }}
          className="h-10 bg-stone-900 px-4 text-stone-50 hover:bg-stone-800"
        >
          <Download className="mr-1.5 h-4 w-4" />
          Unduh CSV
        </Button>
      </div>

      {data && (
        <StatsCards
          stats={data.stats}
          activeFilter={statusFilter}
          onSelectFilter={setStatusFilter}
        />
      )}

      <div className="flex flex-col gap-3 rounded-2xl border border-[#E5E0D5] bg-white p-3.5 shadow-xs lg:flex-row lg:items-center">
        <div className="flex items-center gap-2">
          <Label
            htmlFor="filter-date"
            className="shrink-0 text-xs font-medium text-stone-600"
          >
            Tanggal
          </Label>
          <Input
            id="filter-date"
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="h-9 w-auto border-[#DCD6CA] bg-[#FAF8F4]"
          />
        </div>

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

        <div className="flex items-center gap-2">
          <Select
            value={statusFilter}
            onValueChange={(val) => {
              if (val) setStatusFilter(val);
            }}
          >
            <SelectTrigger className="h-9 w-full border-[#DCD6CA] bg-[#FAF8F4] sm:w-44">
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
              Pilih rentang tanggal laporan. Jam per baris otomatis mengikuti
              lokasi GPS masing-masing.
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
              className="bg-stone-900 text-stone-50 hover:bg-stone-800"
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
