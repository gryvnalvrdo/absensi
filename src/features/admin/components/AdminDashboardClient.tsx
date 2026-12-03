'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, RefreshCw, Search } from 'lucide-react';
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
import { ManualAttendanceModal } from '@/features/admin/components/ManualAttendanceModal';
import { PhotoPreviewModal } from '@/features/admin/components/PhotoPreviewModal';
import { StatsCards } from '@/features/admin/components/StatsCards';
import { SUPPORTED_TIMEZONES } from '@/lib/constants';
import { detectBrowserIndonesianTimezone } from '@/lib/date/timezoneHelper';
import type {
  AdminDailyStats,
  ApiResponse,
  AttendanceLogWithEmployee,
  DailyAttendanceRow,
  EmployeePublic,
} from '@/types/attendance';

interface LogsPayload {
  date: string;
  timezone: string;
  stats: AdminDailyStats;
  rows: DailyAttendanceRow[];
  employees: EmployeePublic[];
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'Semua Anggota' },
  { value: 'complete', label: 'Lengkap (Masuk & Pulang)' },
  { value: 'check_in_only', label: 'Masuk Saja (Belum Pulang)' },
  { value: 'check_out_only', label: 'Pulang Saja (Tanpa Masuk)' },
  { value: 'excused_or_sick', label: 'Izin / Sakit' },
  { value: 'absent', label: 'Belum Absen' },
  { value: 'anomaly', label: 'Ada Catatan Sistem' },
] as const;

export function AdminDashboardClient() {
  const [selectedDate, setSelectedDate] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [timezoneFilter, setTimezoneFilter] = useState<string>(() =>
    typeof window !== 'undefined'
      ? detectBrowserIndonesianTimezone('Asia/Makassar')
      : 'Asia/Makassar'
  );

  const [data, setData] = useState<LogsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [previewLog, setPreviewLog] =
    useState<AttendanceLogWithEmployee | null>(null);
  const [manualModalState, setManualModalState] = useState<{
    open: boolean;
    employeeId?: string;
    mode: 'manual_check_in' | 'manual_check_out' | 'excused' | 'sick';
  }>({ open: false, mode: 'manual_check_in' });

  const [exportOpen, setExportOpen] = useState(false);
  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState('');

  const fetchLogs = useCallback(
    async (
      dateVal: string,
      searchVal: string,
      statusVal: string,
      tzVal: string
    ) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (dateVal) params.set('date', dateVal);
        if (searchVal.trim()) params.set('search', searchVal.trim());
        if (statusVal) params.set('status', statusVal);
        if (tzVal) params.set('tz', tzVal);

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
      void fetchLogs(selectedDate, search, statusFilter, timezoneFilter);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [fetchLogs, selectedDate, search, statusFilter, timezoneFilter]);

  const handleDownloadCsv = () => {
    const from = exportFrom || selectedDate;
    const to = exportTo || from;
    const url = `/api/admin/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&tz=${encodeURIComponent(timezoneFilter)}`;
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

  const selectedTzLabel =
    SUPPORTED_TIMEZONES.find((tz) => tz.value === timezoneFilter)?.shortLabel ??
    'WITA';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Ringkasan &amp; Rekap Absensi Harian
          </h1>
          <p className="text-sm text-slate-500">
            Seluruh anggota tampil dalam 1 tabel harian: Lengkap, Masuk Saja,
            Pulang Saja, Izin/Sakit, atau Belum Absen.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const fallback = selectedDate || data?.date || '';
              setExportFrom(fallback);
              setExportTo(fallback);
              setExportOpen(true);
            }}
            className="bg-white"
          >
            <Download className="mr-1.5 h-4 w-4" />
            Unduh Rekap CSV
          </Button>
          <Button
            type="button"
            onClick={() =>
              setManualModalState({
                open: true,
                mode: 'manual_check_in',
              })
            }
            className="bg-blue-700 text-white hover:bg-blue-800"
          >
            <Plus className="mr-1.5 h-4 w-4" />
            Catat Manual / Izin
          </Button>
        </div>
      </div>

      {data && (
        <StatsCards
          stats={data.stats}
          activeFilter={statusFilter}
          onSelectFilter={setStatusFilter}
        />
      )}

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs lg:flex-row lg:items-center">
        <div className="flex items-center gap-2">
          <Label htmlFor="filter-date" className="shrink-0 text-xs text-slate-500">
            Tanggal
          </Label>
          <Input
            id="filter-date"
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="h-9 w-auto"
          />
        </div>

        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau jabatan..."
            className="h-9 pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={statusFilter}
            onValueChange={(val) => {
              if (val) setStatusFilter(val);
            }}
          >
            <SelectTrigger className="h-9 w-full sm:w-52">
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

          <Select
            value={timezoneFilter}
            onValueChange={(val) => {
              if (val) setTimezoneFilter(val);
            }}
          >
            <SelectTrigger className="h-9 w-28" aria-label="Zona waktu tampilan">
              <SelectValue>{selectedTzLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SUPPORTED_TIMEZONES.map((tz) => (
                <SelectItem key={tz.value} value={tz.value}>
                  {tz.shortLabel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() =>
              void fetchLogs(
                selectedDate,
                search,
                statusFilter,
                timezoneFilter
              )
            }
            title="Muat ulang data"
            aria-label="Muat ulang data"
            className="h-9 w-9 shrink-0"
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
        <div className="rounded-xl border border-slate-200 bg-white p-10">
          <LoadingSpinner label="Memuat data absensi..." />
        </div>
      ) : data ? (
        <AttendanceTable
          rows={data.rows}
          timezone={data.timezone}
          onPreviewPhoto={(log) => setPreviewLog(log)}
          onManualCheckOut={(employeeId) =>
            setManualModalState({
              open: true,
              employeeId,
              mode: 'manual_check_out',
            })
          }
          onManualCheckIn={(employeeId) =>
            setManualModalState({
              open: true,
              employeeId,
              mode: 'manual_check_in',
            })
          }
        />
      ) : null}

      <PhotoPreviewModal
        log={previewLog}
        timezone={data?.timezone ?? timezoneFilter}
        open={Boolean(previewLog)}
        onOpenChange={(open) => {
          if (!open) setPreviewLog(null);
        }}
      />

      <ManualAttendanceModal
        open={manualModalState.open}
        onOpenChange={(open) =>
          setManualModalState((prev) => ({ ...prev, open }))
        }
        employees={data?.employees ?? []}
        defaultDate={selectedDate || data?.date || ''}
        timezone={timezoneFilter}
        initialEmployeeId={manualModalState.employeeId}
        initialMode={manualModalState.mode}
        onSaved={() =>
          void fetchLogs(selectedDate, search, statusFilter, timezoneFilter)
        }
      />

      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Unduh Rekap Absensi (CSV)</DialogTitle>
            <DialogDescription>
              Pilih rentang tanggal laporan ({selectedTzLabel}). File siap dibuka
              di Microsoft Excel.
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
              className="bg-blue-700 text-white hover:bg-blue-800"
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
