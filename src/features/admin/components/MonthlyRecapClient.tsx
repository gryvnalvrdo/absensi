'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Calendar,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Download,
  MapPin,
  RefreshCw,
  Search,
} from 'lucide-react';
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PaginationBar } from '@/components/ui/pagination-bar';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DashboardSkeleton } from '@/components/ui/skeleton';
import {
  SortableTableHead,
  type SortDirection,
} from '@/components/ui/sortable-table-head';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { InfoTooltip } from '@/components/ui/tooltip';
import { MonthlyTrendChart } from '@/features/admin/components/MonthlyTrendChart';
import {
  formatMonthLabelId,
  type MonthlyEmployeeRow,
  type MonthlyRecapResult,
} from '@/lib/attendance/monthlyRecap';
import { formatLateMinutes } from '@/lib/attendance/recordedLateness';
import { formatShortDateId, formatWorkDurationId } from '@/lib/date/timeHelper';
import type { ApiResponse } from '@/types/attendance';

interface MonthlyPayload extends MonthlyRecapResult {
  monthLabel: string;
}

function requiredAttendanceLabel(row: MonthlyEmployeeRow) {
  if (row.requiredStartDate === null) return 'Belum ditetapkan';
  if (!row.workingDaysElapsed) return 'Tidak ada hari wajib';
  return `${row.requiredPresentDays}/${row.workingDaysElapsed} hari wajib`;
}

function shiftMonth(monthStr: string, deltaMonths: number): string {
  const [yStr, mStr] = monthStr.split('-');
  const y = Number.parseInt(yStr ?? '', 10);
  const m = Number.parseInt(mStr ?? '', 10);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthStr;
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 15));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function MonthlyRecapClient() {
  const [month, setMonth] = useState('');
  const [officeFilter, setOfficeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<
    'name' | 'rate' | 'onTime' | 'late' | 'missingOut' | 'absent' | 'workMinutes'
  >('name');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<MonthlyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reqSeqRef = useRef(0);
  const lastQueryKeyRef = useRef<string | null>(null);

  const fetchMonthly = useCallback(
    async (monthVal: string, officeVal: string, silent = false) => {
      const seq = ++reqSeqRef.current;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const params = new URLSearchParams();
        if (monthVal) params.set('month', monthVal);
        if (officeVal && officeVal !== 'all') params.set('office', officeVal);

        const res = await fetch(`/api/admin/monthly?${params.toString()}`, {
          cache: 'no-store',
        });
        const json = (await res.json()) as ApiResponse<MonthlyPayload>;
        if (seq !== reqSeqRef.current) return;

        if (!res.ok || !json.success || !json.data) {
          if (!silent) {
            setError(json.error ?? 'Gagal memuat rekap bulanan.');
          }
          return;
        }

        const payload = json.data;
        lastQueryKeyRef.current = `${payload.month}|${payload.selectedOffice}`;
        setData(payload);
        if (!monthVal) {
          setMonth(payload.month);
        }
      } catch {
        if (seq === reqSeqRef.current && !silent) {
          setError('Gagal terhubung ke server.');
        }
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (lastQueryKeyRef.current === `${month}|${officeFilter}`) {
        reqSeqRef.current += 1;
        setLoading(false);
        setRefreshing(false);
        return;
      }
      void fetchMonthly(month, officeFilter);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [fetchMonthly, month, officeFilter]);

  const visibleRows = useMemo(() => {
    const rows = data?.rows ?? [];
    const q = search.trim().toLowerCase();
    const filtered = q
      ? rows.filter(
          (r) =>
            r.fullName.toLowerCase().includes(q) ||
            r.position.toLowerCase().includes(q) ||
            (r.officeName?.toLowerCase().includes(q) ?? false)
        )
      : [...rows];

    const factor = sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'name':
          cmp = a.fullName.localeCompare(b.fullName, 'id');
          break;
        case 'rate':
          cmp = (a.attendanceRatePercent ?? -1) - (b.attendanceRatePercent ?? -1);
          break;
        case 'onTime':
          cmp = a.onTimeDays - b.onTimeDays;
          break;
        case 'late':
          cmp = a.lateDays - b.lateDays;
          break;
        case 'missingOut':
          cmp = a.missingCheckOutDays - b.missingCheckOutDays;
          break;
        case 'absent':
          cmp = (a.absentDays ?? -1) - (b.absentDays ?? -1);
          break;
        case 'workMinutes':
          cmp = a.totalWorkMinutes - b.totalWorkMinutes;
          break;
      }
      if (cmp === 0) {
        cmp = a.fullName.localeCompare(b.fullName, 'id');
      }
      return cmp * factor;
    });

    return filtered;
  }, [data, search, sortDir, sortKey]);

  const handleSort = (
    nextKey:
      | 'name'
      | 'rate'
      | 'onTime'
      | 'late'
      | 'missingOut'
      | 'absent'
      | 'workMinutes'
  ) => {
    if (sortKey === nextKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(nextKey);
      setSortDir(nextKey === 'name' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return visibleRows.slice(start, start + pageSize);
  }, [pageSize, safePage, visibleRows]);

  const hasActiveFilter = Boolean(search.trim() || officeFilter !== 'all');
  const renderEmptyState = () => (
    <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-8 text-center">
      <p className="text-sm text-zinc-600">
        {hasActiveFilter
          ? 'Tidak ada data rekap yang cocok dengan pencarian atau filter kantor.'
          : 'Belum ada data anggota untuk direkap pada bulan ini.'}
      </p>
      {hasActiveFilter ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setSearch('');
            setOfficeFilter('all');
            setPage(1);
          }}
          className="min-h-9 border-zinc-200 bg-white text-xs text-zinc-800 hover:bg-zinc-50"
        >
          Reset Filter
        </Button>
      ) : (
        <Link
          href="/admin/anggota"
          className="inline-flex min-h-9 items-center rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
        >
          Kelola Data Anggota
        </Link>
      )}
    </div>
  );

  const activeMonth = month || data?.month || '';
  const isViewingCurrentMonth = Boolean(
    !activeMonth || (data?.currentMonth && activeMonth === data.currentMonth)
  );
  const canGoPrevMonth = Boolean(activeMonth);
  const canGoNextMonth = Boolean(
    activeMonth && (!data?.currentMonth || activeMonth < data.currentMonth)
  );

  const selectedOfficeObj = data?.offices.find((o) => o.id === officeFilter);
  const selectedOfficeLabel = selectedOfficeObj
    ? `${selectedOfficeObj.name} (${selectedOfficeObj.totalCount})`
    : 'Semua Kantor';

  const sortLabels: Record<typeof sortKey, string> = {
    name: 'Nama Anggota',
    rate: 'Persentase Hadir',
    onTime: 'Tepat Waktu',
    late: 'Terlambat',
    missingOut: 'Belum Pulang',
    absent: 'Belum Absen',
    workMinutes: 'Total Jam Kerja',
  };

  const handleDownloadCsv = () => {
    const params = new URLSearchParams();
    if (activeMonth) params.set('month', activeMonth);
    if (officeFilter !== 'all') params.set('office', officeFilter);
    const link = document.createElement('a');
    link.href = `/api/admin/monthly/export?${params.toString()}`;
    link.download = `rekap-bulanan-${activeMonth || 'terbaru'}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl">
              Rekap Bulanan
            </h1>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() =>
                void fetchMonthly(month, officeFilter, Boolean(data))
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
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-600">
            <span>{data?.monthLabel ?? 'Memuat periode...'}</span>
            {data && (
              <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium tabular-nums text-zinc-700">
                {data.workingDaysElapsed}/{data.workingDaysInMonth} hari kerja HR (Senin–Jumat)
              </span>
            )}
            {data && data.holidaysInMonth.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200/80">
                <CalendarOff className="h-3 w-3" />
                {data.holidaysInMonth.length} hari libur
              </span>
            )}
            <Link
              href="/admin/pengaturan?tab=general#hari-libur"
              className="inline-flex min-h-7 items-center rounded-md border border-zinc-200 bg-white px-2.5 py-0.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
            >
              Atur Hari Libur
            </Link>
          </div>
        </div>

        <Button
          type="button"
          onClick={handleDownloadCsv}
          disabled={!data}
          className="pressable min-h-11 w-full rounded-full bg-[#232425] px-4 text-xs font-semibold text-[#FAFAFA] hover:bg-black sm:min-h-9 sm:w-auto"
        >
          <Download className="mr-1.5 h-3.5 w-3.5" />
          Unduh Laporan (CSV)
        </Button>
      </div>

      {/* 4 KPI Summary Cards */}
      {data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="surface-card p-4 sm:p-5">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#55595E]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#45B96B]" />
              Rata-rata Hadir
              <InfoTooltip
                label="Penjelasan Rata-rata Hadir"
                content="Dihitung dari kehadiran pada Hari Wajib (Senin sampai Jumat di luar tanggal merah) sejak tanggal mulai wajib absen masing-masing anggota."
              />
            </span>
            <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2 sm:mt-3">
              <p className="text-[28px] leading-none font-medium tracking-[-0.03em] tabular-nums text-[#18181B] sm:text-[32px]">
                {data.summary.avgAttendanceRatePercent === null ? '-' : `${data.summary.avgAttendanceRatePercent}%`}
              </p>
              <span className="text-xs text-[#6B7280]">
                {data.summary.trackedEmployees < data.summary.totalEmployees
                  ? `${data.summary.trackedEmployees}/${data.summary.totalEmployees} anggota wajib`
                  : `${data.summary.trackedEmployees} anggota wajib`}
              </span>
            </div>
          </div>

          <div className="surface-card p-4 sm:p-5">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#55595E]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#18181B]" />
              Total Kehadiran
            </span>
            <div className="mt-2.5 flex items-baseline justify-between gap-2 sm:mt-3">
              <p className="text-[28px] leading-none font-medium tracking-[-0.03em] tabular-nums text-[#18181B] sm:text-[32px]">
                {data.summary.totalPresentDays}
              </p>
              <span className="rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-xs font-medium text-[#55595E]">
                total kehadiran
              </span>
            </div>
          </div>

          <div className="surface-card p-4 sm:p-5">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#55595E]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  data.summary.totalLateDays > 0
                    ? 'bg-[#F59E0B]'
                    : 'bg-zinc-300'
                }`}
              />
              Terlambat
            </span>
            <div className="mt-2.5 flex items-baseline justify-between gap-2 sm:mt-3">
              <p className="text-[28px] leading-none font-medium tracking-[-0.03em] tabular-nums text-[#18181B] sm:text-[32px]">
                {data.summary.totalLateDays}x
              </p>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums ${
                  data.summary.totalLateDays > 0
                    ? 'bg-[#FDF7DD] text-[#B05500]'
                    : 'bg-[#F3F4F6] text-[#55595E]'
                }`}
              >
                {formatLateMinutes(data.summary.totalLateMinutes)}
              </span>
            </div>
          </div>

          <div className="surface-card p-4 sm:p-5">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#55595E]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  data.summary.totalMissingCheckOutDays > 0
                    ? 'bg-[#6F8EF7]'
                    : 'bg-zinc-300'
                }`}
              />
              Belum Pulang
            </span>
            <div className="mt-2.5 flex items-baseline justify-between gap-2 sm:mt-3">
              <p className="text-[28px] leading-none font-medium tracking-[-0.03em] tabular-nums text-[#18181B] sm:text-[32px]">
                {data.summary.totalMissingCheckOutDays}
              </p>
              <span className="rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-xs font-medium text-[#55595E]">
                kejadian
              </span>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
          {error}
        </div>
      )}
      {data && (
        <p className="text-xs text-zinc-600">
          Keterangan: Hadir adalah total hari karyawan absen. Hari Wajib hanya
          menghitung Senin sampai Jumat di luar tanggal merah.
          {data.summary.unknownStartEmployees > 0
            ? ` Mulai wajib absen belum ditetapkan untuk ${data.summary.unknownStartEmployees} anggota (kehadirannya tetap dicatat tanpa hitungan absen wajib).`
            : ''}
        </p>
      )}

      {data && (
        <MonthlyTrendChart
          dailyTrend={data.dailyTrend ?? []}
          totalEmployees={data.summary.totalEmployees}
          monthLabel={data.monthLabel}
        />
      )}

      {/* Main Card with Unified Single-Row Utility Bar */}
      <div className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="flex flex-col gap-2.5 border-b border-zinc-200/80 p-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Search + Office Select */}
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-[240px]">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <Input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari nama atau jabatan..."
                aria-label="Cari nama atau jabatan"
                className="h-9 border-zinc-200 bg-white pl-8 text-base sm:text-xs"
              />
            </div>

            {data && data.offices.length > 0 && (
              <Select
                value={officeFilter}
                onValueChange={(val) => {
                  if (val) {
                    setOfficeFilter(val);
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Filter kantor"
                  className="h-11 w-full rounded-[10px] border-[#D4D7DC] bg-white text-sm sm:h-9 sm:w-auto sm:min-w-[200px] sm:max-w-[260px] lg:text-xs"
                >
                  <MapPin className="size-3.5 shrink-0 text-[#5F6368]" />
                  <SelectValue>{selectedOfficeLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Kantor</SelectItem>
                  {data.offices.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {opt.name} ({opt.totalCount})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {/* Mobile & Tablet Sort Control (< 1024 px, BUG-06) */}
            <div className="flex items-center gap-2 lg:hidden">
              <Select
                value={sortKey}
                onValueChange={(val) => {
                  if (
                    val === 'name' ||
                    val === 'rate' ||
                    val === 'onTime' ||
                    val === 'late' ||
                    val === 'missingOut' ||
                    val === 'absent' ||
                    val === 'workMinutes'
                  ) {
                    setSortKey(val);
                    setSortDir(val === 'name' ? 'asc' : 'desc');
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Urutkan rekap bulanan"
                  className="h-11 flex-1 rounded-[10px] border-[#D4D7DC] bg-white text-sm"
                >
                  <SelectValue>Urutkan: {sortLabels[sortKey]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Nama Anggota</SelectItem>
                  <SelectItem value="late">Terlambat terbanyak</SelectItem>
                  <SelectItem value="rate">Persentase hadir</SelectItem>
                  <SelectItem value="onTime">Tepat waktu</SelectItem>
                  <SelectItem value="missingOut">Belum pulang</SelectItem>
                  <SelectItem value="absent">Belum absen</SelectItem>
                  <SelectItem value="workMinutes">Total jam kerja</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => {
                  setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                  setPage(1);
                }}
                aria-label={
                  sortDir === 'asc'
                    ? 'Urutan naik (klik untuk turun)'
                    : 'Urutan turun (klik untuk naik)'
                }
                title={sortDir === 'asc' ? 'Urutan naik' : 'Urutan turun'}
                className="h-11 w-11 shrink-0 rounded-[10px] border-[#D4D7DC] bg-white text-[#232425]"
              >
                {sortDir === 'asc' ? (
                  <ArrowUpNarrowWide className="h-4 w-4" />
                ) : (
                  <ArrowDownWideNarrow className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>

          {/* Right: Month Stepper + Bulan Ini + Desktop Refresh */}
          <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
            <div className="flex h-9 min-w-0 flex-1 items-center overflow-hidden rounded-lg border border-zinc-200 bg-white sm:flex-none">
              <button
                type="button"
                disabled={!canGoPrevMonth}
                onClick={() => {
                  setMonth(shiftMonth(activeMonth, -1));
                  setPage(1);
                }}
                aria-label="Bulan sebelumnya"
                className="flex h-9 w-8 shrink-0 items-center justify-center text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <div className="relative flex h-9 min-w-0 flex-1 items-center justify-center border-x border-zinc-200 bg-white px-2.5 sm:min-w-[144px] sm:flex-none">
                <span className="pointer-events-none inline-flex items-center gap-1.5 font-sans text-xs font-medium text-zinc-900">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  <span>
                    {activeMonth
                      ? formatMonthLabelId(activeMonth)
                      : 'Pilih bulan'}
                  </span>
                </span>
                <input
                  type="month"
                  value={activeMonth}
                  max={data?.currentMonth ?? undefined}
                  onChange={(e) => {
                    setMonth(e.target.value);
                    setPage(1);
                  }}
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.();
                    } catch {
                      // Abaikan bila browser memblokir showPicker
                    }
                  }}
                  aria-label="Pilih bulan"
                  className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0 outline-none"
                />
              </div>
              <button
                type="button"
                disabled={!canGoNextMonth}
                onClick={() => {
                  setMonth(shiftMonth(activeMonth, 1));
                  setPage(1);
                }}
                aria-label="Bulan berikutnya"
                className="flex h-9 w-8 shrink-0 items-center justify-center text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isViewingCurrentMonth}
              onClick={() => {
                setMonth(data?.currentMonth ?? '');
                setPage(1);
              }}
              className="inline-flex h-9 shrink-0 border-zinc-200 bg-white px-3 text-xs font-medium whitespace-nowrap text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              Bulan Ini
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() =>
                void fetchMonthly(month, officeFilter, Boolean(data))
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
          <div className="p-4 sm:p-5">
            <DashboardSkeleton />
          </div>
        ) : (
          <>
            {/* Mobile & Tablet Cards (< 1024px) */}
            <div className="divide-y divide-zinc-100 md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-4 lg:hidden">
              {visibleRows.length === 0 ? (
                <div className="col-span-full">{renderEmptyState()}</div>
              ) : (
                pagedRows.map((row) => {
                  return (
                    <div
                      key={row.employeeId}
                      className="space-y-2.5 p-4 md:rounded-xl md:border md:border-zinc-200/80 md:bg-zinc-50/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-zinc-950">
                            {row.fullName}
                          </p>
                          <p className="truncate text-xs text-zinc-600">
                            {row.position || '-'}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {row.officeName && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-xs font-medium text-zinc-600">
                                <MapPin className="h-3 w-3 text-zinc-500" />
                                {row.officeName}
                              </span>
                            )}
                            <span className="text-xs text-zinc-600">
                              Mulai wajib: {row.requiredStartDate ? formatShortDateId(row.requiredStartDate) : 'Belum ditetapkan'}
                            </span>
                          </div>
                        </div>
                        {row.attendanceRatePercent === null ? (
                          <span className="shrink-0 rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-600">
                            {requiredAttendanceLabel(row)}
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-emerald-800 ring-1 ring-emerald-200">
                            {row.attendanceRatePercent}%
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-4 gap-2 rounded-xl bg-zinc-50 p-2.5 text-center text-xs">
                        <div>
                          <p className="text-zinc-600">Hadir</p>
                          <p className="font-bold tabular-nums text-zinc-950">
                            {row.presentDays}
                          </p>
                        </div>
                        <div>
                          <p className="text-zinc-600">Tepat</p>
                          <p className="font-bold tabular-nums text-emerald-700">
                            {row.onTimeDays}
                          </p>
                        </div>
                        <div>
                          <p className="text-zinc-600">Telat</p>
                          <p className="font-bold tabular-nums text-amber-700">
                            {row.lateDays}x
                          </p>
                        </div>
                        <div>
                          <p className="text-[#5F6368]">Belum Plg</p>
                          <p className="font-bold tabular-nums text-[#2A58EF]">
                            {row.missingCheckOutDays}
                          </p>
                        </div>
                      </div>
                      <p className="text-xs text-zinc-600">
                        Hadir pada hari wajib: {requiredAttendanceLabel(row)} · Tidak hadir: {row.absentDays ?? 'Belum ditetapkan'}
                      </p>
                      <div className="flex items-center justify-between text-xs text-zinc-600">
                        <span>
                          Total Jam:{' '}
                          <strong className="text-zinc-800">
                            {row.totalWorkMinutes > 0 ? formatWorkDurationId(row.totalWorkMinutes) : '-'}
                          </strong>
                        </span>
                        {row.lateDays > 0 && (
                          <span className="text-amber-700">
                            Terlambat: {formatLateMinutes(row.totalLateMinutes)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table (>= 1024px, bebas scroll horizontal) */}
            <div className="hidden lg:block">
              <Table containerClassName="overflow-x-hidden" className="w-full table-fixed">
                <TableHeader>
                  <TableRow className="border-b border-zinc-200/80 bg-zinc-50/60 hover:bg-zinc-50/60">
                    <SortableTableHead
                      label="Nama"
                      active={sortKey === 'name'}
                      direction={sortDir}
                      onSort={() => handleSort('name')}
                      className="w-[27%] pl-4"
                    />
                    <SortableTableHead
                      label="Kehadiran"
                      active={sortKey === 'rate'}
                      direction={sortDir}
                      onSort={() => handleSort('rate')}
                      className="w-[18%]"
                    />
                    <SortableTableHead
                      label="Tepat"
                      active={sortKey === 'onTime'}
                      direction={sortDir}
                      onSort={() => handleSort('onTime')}
                      align="right"
                      className="w-[9%]"
                    />
                    <SortableTableHead
                      label="Terlambat"
                      active={sortKey === 'late'}
                      direction={sortDir}
                      onSort={() => handleSort('late')}
                      align="right"
                      className="w-[13%]"
                    />
                    <SortableTableHead
                      label="Belum Pulang"
                      active={sortKey === 'missingOut'}
                      direction={sortDir}
                      onSort={() => handleSort('missingOut')}
                      align="right"
                      className="w-[11%]"
                    />
                    <SortableTableHead
                      label="Belum Absen"
                      active={sortKey === 'absent'}
                      direction={sortDir}
                      onSort={() => handleSort('absent')}
                      align="right"
                      className="w-[10%]"
                    />
                    <SortableTableHead
                      label="Total Jam"
                      active={sortKey === 'workMinutes'}
                      direction={sortDir}
                      onSort={() => handleSort('workMinutes')}
                      align="right"
                      className="w-[12%] pr-4"
                    />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="p-0">
                        {renderEmptyState()}
                      </TableCell>
                    </TableRow>
                  ) : (
                    pagedRows.map((row) => {
                      return (
                        <TableRow
                          key={row.employeeId}
                          className="border-b border-zinc-100/90 transition-colors hover:bg-zinc-50/70"
                        >
                          <TableCell className="py-2.5 pl-4 overflow-hidden whitespace-normal">
                            <div className="min-w-0">
                              <p
                                title={row.fullName}
                                className="truncate font-semibold text-zinc-950"
                              >
                                {row.fullName}
                              </p>
                              <p
                                title={row.position || undefined}
                                className="truncate text-xs text-zinc-600"
                              >
                                {row.position || '-'}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {row.officeName && (
                                  <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-xs font-medium text-zinc-600">
                                    <MapPin className="h-3 w-3 shrink-0 text-zinc-500" />
                                    <span className="truncate">{row.officeName}</span>
                                  </span>
                                )}
                                <span className="truncate text-xs text-zinc-600">
                                  Wajib: {row.requiredStartDate ? formatShortDateId(row.requiredStartDate) : 'Belum diatur'}
                                </span>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="py-2.5 whitespace-normal">
                            <p className="text-xs text-zinc-600">Hadir: {row.presentDays} hari</p>
                            {row.attendanceRatePercent === null ? (
                              <span className="inline-flex rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">
                                {requiredAttendanceLabel(row)}
                              </span>
                            ) : (
                              <div className="w-full max-w-[132px] space-y-1">
                                <div className="flex items-center justify-between text-xs tabular-nums">
                                  <span className="font-semibold text-zinc-900">
                                    {requiredAttendanceLabel(row)}
                                  </span>
                                  <span className="text-zinc-600">
                                    {row.attendanceRatePercent}%
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
                                  <div
                                    className="h-full rounded-full bg-emerald-600"
                                    style={{
                                      width: `${row.attendanceRatePercent}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="py-2.5 text-right font-semibold tabular-nums text-emerald-700">
                            {row.onTimeDays}
                          </TableCell>
                          <TableCell className="py-2.5 text-right tabular-nums whitespace-normal">
                            {row.lateDays > 0 ? (
                              <span className="font-semibold text-amber-700">
                                {row.lateDays}x{' '}
                                <span className="text-xs font-normal text-amber-700">
                                  ({formatLateMinutes(row.totalLateMinutes)})
                                </span>
                              </span>
                            ) : (
                              <span className="text-zinc-600">0</span>
                            )}
                          </TableCell>
                          <TableCell className="py-2.5 text-right tabular-nums">
                            {row.missingCheckOutDays > 0 ? (
                              <span className="font-semibold text-sky-700">
                                {row.missingCheckOutDays}
                              </span>
                            ) : (
                              <span className="text-zinc-600">0</span>
                            )}
                          </TableCell>
                          <TableCell className="py-2.5 text-right tabular-nums">
                            {row.absentDays === null ? (
                              <span className="text-xs text-zinc-600">-</span>
                            ) : row.absentDays > 0 ? (
                              <span className="font-medium text-rose-700">
                                {row.absentDays}
                              </span>
                            ) : (
                              <span className="text-zinc-600">0</span>
                            )}
                          </TableCell>
                          <TableCell className="py-2.5 pr-4 text-right text-xs font-medium tabular-nums text-zinc-800 whitespace-normal">
                            {row.totalWorkMinutes > 0
                              ? formatWorkDurationId(row.totalWorkMinutes)
                              : '-'}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            <PaginationBar
              page={safePage}
              pageSize={pageSize}
              totalItems={visibleRows.length}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
              itemLabel="anggota"
            />
          </>
        )}
      </div>
    </div>
  );
}
