'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  formatMonthLabelId,
  type MonthlyRecapResult,
} from '@/lib/attendance/monthlyRecap';
import { formatShortDateId, formatWorkDurationId } from '@/lib/date/timeHelper';
import type { ApiResponse } from '@/types/attendance';

interface MonthlyPayload extends MonthlyRecapResult {
  monthLabel: string;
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
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.position.toLowerCase().includes(q)
    );
  }, [data, search]);

  const activeMonth = month || data?.month || '';
  const isViewingCurrentMonth = Boolean(
    !activeMonth || (data?.currentMonth && activeMonth === data.currentMonth)
  );
  const canGoPrevMonth = Boolean(
    activeMonth &&
      (!data?.firstRecordedMonth || activeMonth > data.firstRecordedMonth)
  );
  const canGoNextMonth = Boolean(
    activeMonth && (!data?.currentMonth || activeMonth < data.currentMonth)
  );

  const monthStart = data ? `${data.month}-01` : '';
  const monthEnd = data ? `${data.month}-31` : '';
  const startedMidMonth = Boolean(
    data?.firstRecordedDate &&
      monthStart &&
      data.firstRecordedDate > monthStart &&
      data.firstRecordedDate <= monthEnd
  );

  const selectedOfficeObj = data?.offices.find((o) => o.id === officeFilter);
  const selectedOfficeLabel = selectedOfficeObj
    ? `${selectedOfficeObj.name} (${selectedOfficeObj.totalCount})`
    : 'Semua Kantor';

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
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            <span>{data?.monthLabel ?? 'Memuat periode...'}</span>
            {data && (
              <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-zinc-700">
                {data.workingDaysInMonth === 0
                  ? 'Belum ada data bulan ini'
                  : `${data.workingDaysElapsed}/${data.workingDaysInMonth} hari kerja`}
              </span>
            )}
            {startedMidMonth && data?.firstRecordedDate && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200/80">
                Dihitung sejak {formatShortDateId(data.firstRecordedDate)}
              </span>
            )}
            {data && data.holidaysInMonth.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200/80">
                <CalendarOff className="h-3 w-3" />
                {data.holidaysInMonth.length} hari libur
              </span>
            )}
          </div>
        </div>

        <Button
          type="button"
          onClick={handleDownloadCsv}
          disabled={!data}
          className="hidden h-9 rounded-lg bg-[#18181B] px-3.5 text-xs font-semibold text-white hover:bg-zinc-800 sm:inline-flex"
        >
          <Download className="mr-1.5 h-3.5 w-3.5" />
          Unduh CSV Bulanan
        </Button>
      </div>

      {/* 4 KPI Summary Cards */}
      {data && (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-zinc-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-4">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Rata-rata Hadir
            </span>
            <div className="mt-2.5 flex flex-wrap items-baseline gap-1.5 sm:mt-3">
              <p className="text-2xl font-bold tracking-tight tabular-nums text-zinc-950 sm:text-3xl">
                {data.summary.avgAttendanceRatePercent}%
              </p>
              <span className="text-xs text-zinc-400">
                {data.summary.trackedEmployees < data.summary.totalEmployees
                  ? `${data.summary.trackedEmployees}/${data.summary.totalEmployees} tercatat`
                  : `${data.summary.trackedEmployees} anggota tercatat`}
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-4">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600">
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-900" />
              Total Kehadiran
            </span>
            <div className="mt-2.5 flex items-baseline gap-1.5 sm:mt-3">
              <p className="text-2xl font-bold tracking-tight tabular-nums text-zinc-950 sm:text-3xl">
                {data.summary.totalPresentDays}
              </p>
              <span className="text-xs text-zinc-400">hari-orang</span>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-4">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  data.summary.totalLateDays > 0
                    ? 'bg-amber-500'
                    : 'bg-zinc-300'
                }`}
              />
              Terlambat
            </span>
            <div className="mt-2.5 flex items-baseline gap-1.5 sm:mt-3">
              <p
                className={`text-2xl font-bold tracking-tight tabular-nums sm:text-3xl ${
                  data.summary.totalLateDays > 0
                    ? 'text-amber-600'
                    : 'text-zinc-950'
                }`}
              >
                {data.summary.totalLateDays}x
              </p>
              <span className="text-xs text-zinc-400">
                {data.summary.totalLateMinutes} menit
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-4">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  data.summary.totalMissingCheckOutDays > 0
                    ? 'bg-sky-500'
                    : 'bg-zinc-300'
                }`}
              />
              Lupa Pulang
            </span>
            <div className="mt-2.5 flex items-baseline gap-1.5 sm:mt-3">
              <p
                className={`text-2xl font-bold tracking-tight tabular-nums sm:text-3xl ${
                  data.summary.totalMissingCheckOutDays > 0
                    ? 'text-sky-700'
                    : 'text-zinc-950'
                }`}
              >
                {data.summary.totalMissingCheckOutDays}
              </p>
              <span className="text-xs text-zinc-400">kejadian</span>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
          {error}
        </div>
      )}

      {/* Main Card with Unified Single-Row Utility Bar */}
      <div className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="flex flex-col gap-2.5 border-b border-zinc-200/80 p-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Search + Office Select */}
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

            {data && data.offices.length > 0 && (
              <Select
                value={officeFilter}
                onValueChange={(val) => {
                  if (val) setOfficeFilter(val);
                }}
              >
                <SelectTrigger
                  aria-label="Filter kantor"
                  className="h-9 w-full border-zinc-200 bg-white text-xs sm:w-auto sm:min-w-[210px] sm:max-w-[270px]"
                >
                  <MapPin className="size-3.5 shrink-0 text-zinc-400" />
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
          </div>

          {/* Right: Month Stepper + Bulan Ini + Desktop Refresh */}
          <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
            <div className="flex h-9 min-w-0 flex-1 items-center overflow-hidden rounded-lg border border-zinc-200 bg-white sm:flex-none">
              <button
                type="button"
                disabled={!canGoPrevMonth}
                onClick={() => setMonth(shiftMonth(activeMonth, -1))}
                aria-label="Bulan sebelumnya"
                className="flex h-9 w-8 shrink-0 items-center justify-center text-zinc-500 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <div className="relative flex h-9 min-w-0 flex-1 items-center justify-center border-x border-zinc-200 bg-white px-2.5 sm:min-w-[144px] sm:flex-none">
                <span className="pointer-events-none inline-flex items-center gap-1.5 font-sans text-xs font-medium text-zinc-900">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span>
                    {activeMonth
                      ? formatMonthLabelId(activeMonth)
                      : 'Pilih bulan'}
                  </span>
                </span>
                <input
                  type="month"
                  value={activeMonth}
                  min={data?.firstRecordedMonth ?? undefined}
                  max={data?.currentMonth ?? undefined}
                  onChange={(e) => setMonth(e.target.value)}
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
                onClick={() => setMonth(shiftMonth(activeMonth, 1))}
                aria-label="Bulan berikutnya"
                className="flex h-9 w-8 shrink-0 items-center justify-center text-zinc-500 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMonth(data?.currentMonth ?? '')}
              className={`h-9 shrink-0 border-zinc-200 bg-white px-3 text-xs font-medium whitespace-nowrap text-zinc-700 hover:bg-zinc-50 ${
                isViewingCurrentMonth ? 'hidden sm:inline-flex' : 'inline-flex'
              }`}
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
          <div className="p-12">
            <LoadingSpinner label="Menghitung rekap bulanan..." />
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="divide-y divide-zinc-100 md:hidden">
              {visibleRows.length === 0 ? (
                <div className="p-8 text-center text-sm text-zinc-500">
                  Belum ada data anggota.
                </div>
              ) : (
                visibleRows.map((row) => {
                  const notStartedYet =
                    row.workingDaysElapsed === 0 && row.presentDays === 0;
                  const rowMidMonthStart = Boolean(
                    row.firstAttendanceDate &&
                      monthStart &&
                      row.firstAttendanceDate > monthStart &&
                      row.firstAttendanceDate <= monthEnd
                  );

                  return (
                    <div key={row.employeeId} className="space-y-2.5 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-zinc-950">
                            {row.fullName}
                          </p>
                          <p className="truncate text-xs text-zinc-500">
                            {row.position || '-'}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {row.officeName && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                                <MapPin className="h-2.5 w-2.5 text-zinc-400" />
                                {row.officeName}
                              </span>
                            )}
                            {rowMidMonthStart && row.firstAttendanceDate && (
                              <span className="text-[10px] text-zinc-400">
                                Mulai {formatShortDateId(row.firstAttendanceDate)}
                              </span>
                            )}
                          </div>
                        </div>
                        {notStartedYet ? (
                          <span className="shrink-0 rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-500">
                            Belum mulai
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-emerald-800 ring-1 ring-emerald-200">
                            {row.attendanceRatePercent}%
                          </span>
                        )}
                      </div>

                      {!notStartedYet && (
                        <>
                          <div className="grid grid-cols-4 gap-2 rounded-xl bg-zinc-50 p-2.5 text-center text-[11px]">
                            <div>
                              <p className="text-zinc-500">Hadir</p>
                              <p className="font-bold tabular-nums text-zinc-950">
                                {row.presentDays}/{row.workingDaysElapsed}
                              </p>
                            </div>
                            <div>
                              <p className="text-zinc-500">Tepat</p>
                              <p className="font-bold tabular-nums text-emerald-700">
                                {row.onTimeDays}
                              </p>
                            </div>
                            <div>
                              <p className="text-zinc-500">Telat</p>
                              <p className="font-bold tabular-nums text-amber-700">
                                {row.lateDays}x
                              </p>
                            </div>
                            <div>
                              <p className="text-zinc-500">Lupa Plg</p>
                              <p className="font-bold tabular-nums text-sky-700">
                                {row.missingCheckOutDays}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-xs text-zinc-500">
                            <span>
                              Total Jam:{' '}
                              <strong className="text-zinc-800">
                                {row.totalWorkMinutes > 0
                                  ? formatWorkDurationId(row.totalWorkMinutes)
                                  : '-'}
                              </strong>
                            </span>
                            {row.totalLateMinutes > 0 && (
                              <span className="text-amber-700">
                                +{row.totalLateMinutes} mnt telat
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-zinc-200/80 bg-zinc-50/50 hover:bg-zinc-50/50">
                    <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Anggota
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Kehadiran
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Tepat
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Terlambat
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Lupa Pulang
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Belum Absen
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Total Jam Kerja
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-10 text-center text-sm text-zinc-500"
                      >
                        Belum ada data anggota.
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleRows.map((row) => {
                      const notStartedYet =
                        row.workingDaysElapsed === 0 && row.presentDays === 0;
                      const rowMidMonthStart = Boolean(
                        row.firstAttendanceDate &&
                          monthStart &&
                          row.firstAttendanceDate > monthStart &&
                          row.firstAttendanceDate <= monthEnd
                      );

                      return (
                        <TableRow
                          key={row.employeeId}
                          className="border-b border-zinc-100 hover:bg-zinc-50/70"
                        >
                          <TableCell>
                            <div>
                              <p className="font-semibold text-zinc-950">
                                {row.fullName}
                              </p>
                              <p className="text-xs text-zinc-500">
                                {row.position || '-'}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {row.officeName && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                                    <MapPin className="h-2.5 w-2.5 text-zinc-400" />
                                    {row.officeName}
                                  </span>
                                )}
                                {rowMidMonthStart && row.firstAttendanceDate && (
                                  <span className="text-[10px] text-zinc-400">
                                    Mulai {formatShortDateId(row.firstAttendanceDate)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            {notStartedYet ? (
                              <span className="inline-flex rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-500">
                                Belum mulai
                              </span>
                            ) : (
                              <div className="w-36 space-y-1">
                                <div className="flex items-center justify-between text-xs tabular-nums">
                                  <span className="font-semibold text-zinc-900">
                                    {row.presentDays}/{row.workingDaysElapsed} hari
                                  </span>
                                  <span className="text-zinc-500">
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
                          <TableCell className="text-right font-semibold tabular-nums text-emerald-700">
                            {notStartedYet ? (
                              <span className="font-normal text-zinc-400">-</span>
                            ) : (
                              row.onTimeDays
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {notStartedYet ? (
                              <span className="text-zinc-400">-</span>
                            ) : row.lateDays > 0 ? (
                              <span className="font-semibold text-amber-700">
                                {row.lateDays}x{' '}
                                <span className="text-xs font-normal text-amber-600">
                                  ({row.totalLateMinutes}m)
                                </span>
                              </span>
                            ) : (
                              <span className="text-zinc-400">0</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {notStartedYet ? (
                              <span className="text-zinc-400">-</span>
                            ) : row.missingCheckOutDays > 0 ? (
                              <span className="font-semibold text-sky-700">
                                {row.missingCheckOutDays}
                              </span>
                            ) : (
                              <span className="text-zinc-400">0</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {notStartedYet ? (
                              <span className="text-zinc-400">-</span>
                            ) : row.absentDays > 0 ? (
                              <span className="font-medium text-rose-600">
                                {row.absentDays}
                              </span>
                            ) : (
                              <span className="text-zinc-400">0</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right text-xs font-medium tabular-nums text-zinc-800">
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
          </>
        )}
      </div>
    </div>
  );
}
