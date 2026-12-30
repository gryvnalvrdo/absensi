'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Calendar,
  CalendarOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  History,
  MapPin,
  RefreshCw,
  Search,
  Send,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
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
import { DashboardSkeleton, TableRowsSkeleton } from '@/components/ui/skeleton';
import type { SortDirection } from '@/components/ui/sortable-table-head';
import { useToast } from '@/components/ui/toast';
import { useAdminName } from '@/features/admin/components/AdminTopBar';
import {
  AttendanceTable,
  type AttendanceSortKey,
} from '@/features/admin/components/AttendanceTable';
import { DailyAnalyticsStrip } from '@/features/admin/components/DailyAnalyticsStrip';
import {
  DailyDialogs,
  type AttendanceCorrectionLogItem,
} from '@/features/admin/components/DailyDialogs';
import { OverrideTimeModal } from '@/features/admin/components/OverrideTimeModal';
import { PhotoPreviewModal } from '@/features/admin/components/PhotoPreviewModal';
import { useRealtimeAttendance } from '@/features/admin/hooks/useRealtimeAttendance';
import { useBeforeUnloadGuard } from '@/hooks/useUnsavedGuard';
import { formatLateMinutes } from '@/lib/attendance/recordedLateness';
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
  pendingTelegramCount?: number;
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

function getGreetingByHour(hour: number): string {
  if (hour >= 4 && hour < 11) return 'Selamat pagi';
  if (hour >= 11 && hour < 15) return 'Selamat siang';
  if (hour >= 15 && hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

export function AdminDashboardClient() {
  const toast = useToast();
  const adminName = useAdminName();
  const [selectedDate, setSelectedDate] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [officeFilter, setOfficeFilter] = useState('all');
  const [sortKey, setSortKey] = useState<AttendanceSortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const [greeting, setGreeting] = useState('Selamat datang');
  const [data, setData] = useState<LogsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterPending, setFilterPending] = useState(false);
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

  const [correctionsOpen, setCorrectionsOpen] = useState(false);
  const [correctionsLoading, setCorrectionsLoading] = useState(false);
  const [correctionsItems, setCorrectionsItems] = useState<
    AttendanceCorrectionLogItem[]
  >([]);

  useBeforeUnloadGuard(
    Boolean(manualTarget && (manualSubmitting || manualNote.trim().length > 0))
  );

  const previousVersionsRef = useRef<Map<string, string>>(new Map());
  const highlightTimeoutRef = useRef<number | null>(null);
  const lastQueryKeyRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setGreeting(getGreetingByHour(new Date().getHours()));
      const params = new URLSearchParams(window.location.search);
      const st = params.get('status');
      const sr = params.get('search');
      const of = params.get('office');
      if (st && ['all', 'complete', 'check_in_only', 'late', 'check_out_only', 'absent'].includes(st)) {
        setStatusFilter(st);
      }
      if (sr) setSearch(sr);
      if (of) setOfficeFilter(of);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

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
          setFilterPending(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (
        lastQueryKeyRef.current ===
        `${selectedDate}|${statusFilter}|${officeFilter}`
      ) {
        requestSeqRef.current += 1;
        setLoading(false);
        setFilterPending(false);
        setRefreshing(false);
        return;
      }
      void fetchLogs(selectedDate, statusFilter, officeFilter);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [fetchLogs, officeFilter, selectedDate, statusFilter]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current !== null) {
        window.clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  const applyFilterChange = (
    nextStatus: string,
    nextOffice = officeFilter,
    nextDate = selectedDate
  ) => {
    if (lastQueryKeyRef.current !== `${nextDate}|${nextStatus}|${nextOffice}`) {
      setFilterPending(true);
    }
    setStatusFilter(nextStatus);
    setOfficeFilter(nextOffice);
    setSelectedDate(nextDate);
    setPage(1);
  };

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

  const hasCheckOutOnly = Boolean(data && data.stats.checkOutOnlyCount > 0);
  const filterTabs: Array<{ value: string; label: string; count: number }> = [
    { value: 'all', label: 'Semua Status', count: totalRowsInScope },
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

  const selectedStatusTab =
    filterTabs.find((tab) => tab.value === statusFilter) ?? filterTabs[0]!;
  const selectedStatusLabel = `${selectedStatusTab.label} (${selectedStatusTab.count})`;
  const isViewingToday = Boolean(
    !activeDateStr || (data?.todayDate && activeDateStr === data.todayDate)
  );
  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) + (officeFilter !== 'all' ? 1 : 0);

  const visibleRows = useMemo(() => {
    const rows = data?.rows ?? [];
    const query = search.trim().toLowerCase();
    const filtered = query
      ? rows.filter(
          (row) =>
            row.employee.full_name.toLowerCase().includes(query) ||
            row.employee.position.toLowerCase().includes(query) ||
            (row.office_name?.toLowerCase().includes(query) ?? false)
        )
      : [...rows];

    if (!sortKey) return filtered;

    const factor = sortDir === 'asc' ? 1 : -1;
    const statusOrder: Record<string, number> = {
      complete: 0,
      check_in_only: 1,
      check_out_only: 2,
      absent: 3,
    };

    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'name':
          cmp = a.employee.full_name.localeCompare(b.employee.full_name, 'id');
          break;
        case 'status':
          cmp =
            (statusOrder[a.completion_status] ?? 9) -
            (statusOrder[b.completion_status] ?? 9);
          break;
        case 'time': {
          const tA = a.log
            ? new Date(a.log.check_out_at ?? a.log.check_in_at).getTime()
            : -1;
          const tB = b.log
            ? new Date(b.log.check_out_at ?? b.log.check_in_at).getTime()
            : -1;
          cmp = tA - tB;
          break;
        }
        case 'location': {
          const locA = a.office_name ?? '\uffff';
          const locB = b.office_name ?? '\uffff';
          cmp = locA.localeCompare(locB, 'id');
          break;
        }
      }
      if (cmp === 0) {
        cmp = a.employee.full_name.localeCompare(b.employee.full_name, 'id');
      }
      return cmp * factor;
    });

    return filtered;
  }, [data, search, sortDir, sortKey]);

  const handleSort = (nextKey: AttendanceSortKey) => {
    if (sortKey === nextKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(nextKey);
      setSortDir(nextKey === 'time' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return visibleRows.slice(start, start + pageSize);
  }, [pageSize, safePage, visibleRows]);

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllOnPage = () => {
    const pageIds = pagedRows.map((r) => r.employee.id);
    const allChecked =
      pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of pageIds) {
        if (allChecked) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const handleResetCheckOut = async (logId: string, reason: string) => {
    try {
      const expectedUpdatedAt =
        previewState?.row.log?.id === logId
          ? previewState.row.log.updated_at
          : undefined;
      const res = await fetch('/api/admin/logs/reset-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ logId, reason, expectedUpdatedAt }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        const errMsg = json?.error ?? 'Gagal reset absen pulang.';
        toast.error(errMsg);
        if (res.status === 409) {
          await fetchLogs(selectedDate, statusFilter, officeFilter, { silent: true });
        }
        return;
      }
      setPreviewState(null);
      toast.success('Absen pulang berhasil direset.');
      await fetchLogs(selectedDate, statusFilter, officeFilter, { silent: true });
    } catch {
      toast.error('Gagal terhubung ke server.');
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
          expectedUpdatedAt: overrideTarget.log.updated_at,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        data?: { isLate?: boolean; lateMinutes?: number | null };
      } | null;
      if (!res.ok) {
        const errMsg = json?.error ?? 'Gagal mengubah jam absensi.';
        setOverrideError(errMsg);
        if (res.status === 409) {
          toast.error(errMsg);
          await fetchLogs(selectedDate, statusFilter, officeFilter, { silent: true });
        }
        return;
      }
      const empName = overrideTarget.employee.full_name;
      const newStatusLabel = json?.data?.isLate
        ? `Terlambat (${formatLateMinutes(json.data.lateMinutes)})`
        : 'Tepat Waktu';
      setOverrideTarget(null);
      toast.success(
        `Jam masuk ${empName} diubah menjadi ${overrideCheckInTime} (${newStatusLabel}).`
      );
      await fetchLogs(selectedDate, statusFilter, officeFilter, { silent: true });
    } catch {
      setOverrideError('Gagal terhubung ke server.');
    } finally {
      setOverrideSubmitting(false);
    }
  };

  const handleSubmitManualCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTarget) return;
    setManualSubmitting(true);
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
        toast.error(json?.error ?? 'Gagal mencatat absen masuk manual.');
        return;
      }
      const empName = manualTarget.employee.full_name;
      setManualTarget(null);
      toast.success(`Absen masuk manual ${empName} (${manualTime}) tersimpan.`);
      await fetchLogs(selectedDate, statusFilter, officeFilter, { silent: true });
    } catch {
      toast.error('Gagal terhubung ke server.');
    } finally {
      setManualSubmitting(false);
    }
  };

  const handleOpenCorrectionsDialog = async () => {
    setCorrectionsOpen(true);
    setCorrectionsLoading(true);
    try {
      const targetDate = selectedDate || data?.date || '';
      const params = new URLSearchParams();
      if (targetDate) params.set('date', targetDate);
      params.set('limit', '50');
      const res = await fetch(
        `/api/admin/logs/corrections?${params.toString()}`,
        { cache: 'no-store' }
      );
      const json = (await res.json()) as ApiResponse<{
        items: AttendanceCorrectionLogItem[];
      }>;
      if (res.ok && json.success && json.data) {
        setCorrectionsItems(json.data.items);
      } else {
        setCorrectionsItems([]);
      }
    } catch {
      setCorrectionsItems([]);
    } finally {
      setCorrectionsLoading(false);
    }
  };

  if (loading && !data) {
    return <DashboardSkeleton />;
  }

  const lateCount = data?.stats.lateCount ?? 0;
  const absentCount = data?.stats.absentCount ?? 0;
  const pendingTelegramCount = data?.pendingTelegramCount ?? 0;

  return (
    <div className="animate-view-enter space-y-5">
      {/* Personal Greeting & Two-Tone Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#6B7280]">
            {greeting}, <span className="text-[#18181B]">{adminName}</span>
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[#18181B]">
              Rekap Harian
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                connectionState === 'live'
                  ? 'bg-[#DEF0E0] text-[#166B1D]'
                  : 'bg-[#EDEDED] text-[#55595E]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connectionState === 'live'
                    ? 'animate-pulse bg-[#269E2E]'
                    : 'bg-[#5F6368]'
                }`}
              />
              Live
            </span>
            {data?.holiday && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF7DD] px-2.5 py-0.5 text-xs font-medium text-[#B05500]">
                <CalendarOff className="h-3.5 w-3.5 shrink-0" />
                Libur: {data.holiday.name}
              </span>
            )}
            {pendingTelegramCount > 0 && (
              <Link
                href="/admin/telegram"
                className="inline-flex items-center gap-1 rounded-full bg-[#ECF0FE] px-2.5 py-0.5 text-xs font-medium text-[#2A58EF] transition-colors hover:bg-[#DFE6FC]"
              >
                <Send className="h-3 w-3 shrink-0" />
                {pendingTelegramCount} Telegram menunggu
              </Link>
            )}
          </div>
          {activeDateLabel && (
            <p className="mt-1 text-xs font-medium text-[#6B7280]">
              {activeDateLabel}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleOpenCorrectionsDialog()}
            className="min-h-11 rounded-full border-[#D4D7DC] bg-white px-4 text-xs font-medium text-[#18181B] hover:bg-[#F3F4F6] lg:min-h-9"
          >
            <History className="mr-1.5 h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
            Riwayat Koreksi
          </Button>
          <Button
            type="button"
            onClick={() => {
              const fallback = selectedDate || data?.date || '';
              setExportFrom(fallback);
              setExportTo(fallback);
              setExportOpen(true);
            }}
            className="pressable min-h-11 rounded-full bg-[#18181B] px-4 text-xs font-semibold text-[#FAFAFA] hover:bg-black lg:min-h-9"
          >
            <Download className="mr-1.5 h-3.5 w-3.5 shrink-0" />
            Unduh Laporan (CSV)
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="animate-error-shake rounded-2xl border border-[#EA4604]/25 bg-[#FEF1EB] p-3.5 text-sm text-[#BF3500]"
        >
          {error}
        </div>
      )}

      {/* 4 Interactive Daily KPI Cards (Seragam ala SaaS modern: ikon chip putih + gradien lembut + angka tinta #18181B) */}
      {data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {/* Hadir Hari Ini */}
          <button
            type="button"
            onClick={() => applyFilterChange('all')}
            aria-pressed={statusFilter === 'all'}
            style={{
              backgroundImage:
                'radial-gradient(115% 85% at 100% 0%, rgba(99, 132, 255, 0.14) 0%, rgba(147, 197, 253, 0.06) 45%, transparent 72%)',
            }}
            className={`surface-card pressable group flex flex-col justify-between p-4 text-left transition-all duration-150 sm:p-5 ${
              statusFilter === 'all'
                ? 'shadow-[inset_0_0_0_1.5px_#18181B,0_1px_2px_rgba(0,0,0,0.03)]'
                : 'hover:ring-1 hover:ring-black/15'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-white text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.07)] sm:h-8 sm:w-8 sm:rounded-[10px]">
                  <UserCheck className="h-3.5 w-3.5 text-[#2A58EF] sm:h-4 sm:w-4" />
                </span>
                <span className="text-xs font-medium leading-tight text-[#55595E] sm:truncate sm:text-[13px]">
                  Hadir Hari Ini
                </span>
              </div>
              <span className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/80 text-[#6B7280] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.07)] sm:inline-flex">
                <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </div>
            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[28px] leading-none font-medium tracking-[-0.03em] tabular-nums text-[#18181B] sm:text-[32px]">
                {attendedCount}
                <span className="text-sm font-normal text-[#6B7280]">
                  /{data.stats.totalActiveEmployees}
                </span>
              </p>
              <span className="rounded-full bg-[#DEF0E0] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[#166B1D]">
                {attendancePct}%
              </span>
            </div>
          </button>

          {/* Belum Pulang */}
          <button
            type="button"
            onClick={() =>
              applyFilterChange(
                statusFilter === 'check_in_only' ? 'all' : 'check_in_only'
              )
            }
            aria-pressed={statusFilter === 'check_in_only'}
            className={`surface-card pressable group flex flex-col justify-between p-4 text-left transition-all duration-150 sm:p-5 ${
              statusFilter === 'check_in_only'
                ? 'shadow-[inset_0_0_0_1.5px_#18181B,0_1px_2px_rgba(0,0,0,0.03)]'
                : 'hover:ring-1 hover:ring-black/15'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-white text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.07)] sm:h-8 sm:w-8 sm:rounded-[10px]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#269E2E] sm:h-4 sm:w-4" />
                </span>
                <span className="text-xs font-medium leading-tight text-[#55595E] sm:truncate sm:text-[13px]">
                  Belum Pulang
                </span>
              </div>
              <span className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/80 text-[#6B7280] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.07)] sm:inline-flex">
                <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </div>
            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[28px] leading-none font-medium tracking-[-0.03em] tabular-nums text-[#18181B] sm:text-[32px]">
                {data.stats.checkInOnlyCount}
              </p>
              <span className="rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[#55595E]">
                {data.stats.completeCount} sudah pulang
              </span>
            </div>
          </button>

          {/* Terlambat */}
          <button
            type="button"
            onClick={() =>
              applyFilterChange(statusFilter === 'late' ? 'all' : 'late')
            }
            aria-pressed={statusFilter === 'late'}
            style={
              lateCount > 0
                ? {
                    backgroundImage:
                      'radial-gradient(115% 85% at 100% 0%, rgba(251, 191, 36, 0.16) 0%, rgba(251, 146, 60, 0.06) 45%, transparent 72%)',
                  }
                : undefined
            }
            className={`surface-card pressable group flex flex-col justify-between p-4 text-left transition-all duration-150 sm:p-5 ${
              statusFilter === 'late'
                ? 'shadow-[inset_0_0_0_1.5px_#18181B,0_1px_2px_rgba(0,0,0,0.03)]'
                : 'hover:ring-1 hover:ring-black/15'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-white text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.07)] sm:h-8 sm:w-8 sm:rounded-[10px]">
                  <Clock className="h-3.5 w-3.5 text-[#B05500] sm:h-4 sm:w-4" />
                </span>
                <span className="text-xs font-medium leading-tight text-[#55595E] sm:truncate sm:text-[13px]">
                  Terlambat
                </span>
              </div>
              <span className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/80 text-[#6B7280] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.07)] sm:inline-flex">
                <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </div>
            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[28px] leading-none font-medium tracking-[-0.03em] tabular-nums text-[#18181B] sm:text-[32px]">
                {lateCount}
              </p>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums ${
                  lateCount > 0
                    ? 'bg-[#FDF7DD] text-[#B05500]'
                    : 'bg-[#F3F4F6] text-[#55595E]'
                }`}
              >
                {lateCount > 0 ? 'anggota' : 'nihil'}
              </span>
            </div>
          </button>

          {/* Belum Absen */}
          <button
            type="button"
            onClick={() =>
              applyFilterChange(statusFilter === 'absent' ? 'all' : 'absent')
            }
            aria-pressed={statusFilter === 'absent'}
            style={
              absentCount > 0
                ? {
                    backgroundImage:
                      'radial-gradient(115% 85% at 100% 0%, rgba(244, 114, 182, 0.11) 0%, rgba(251, 146, 60, 0.05) 45%, transparent 72%)',
                  }
                : undefined
            }
            className={`surface-card pressable group flex flex-col justify-between p-4 text-left transition-all duration-150 sm:p-5 ${
              statusFilter === 'absent'
                ? 'shadow-[inset_0_0_0_1.5px_#18181B,0_1px_2px_rgba(0,0,0,0.03)]'
                : 'hover:ring-1 hover:ring-black/15'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-white text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.07)] sm:h-8 sm:w-8 sm:rounded-[10px]">
                  <UserX className="h-3.5 w-3.5 text-[#BF3500] sm:h-4 sm:w-4" />
                </span>
                <span className="text-xs font-medium leading-tight text-[#55595E] sm:truncate sm:text-[13px]">
                  Belum Absen
                </span>
              </div>
              <span className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/80 text-[#6B7280] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.07)] sm:inline-flex">
                <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </div>
            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[28px] leading-none font-medium tracking-[-0.03em] tabular-nums text-[#18181B] sm:text-[32px]">
                {absentCount}
              </p>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums ${
                  absentCount > 0
                    ? 'bg-[#FEF1EB] text-[#BF3500]'
                    : 'bg-[#F3F4F6] text-[#55595E]'
                }`}
              >
                {absentCount > 0 ? 'anggota' : 'lengkap'}
              </span>
            </div>
          </button>
        </div>
      )}

      {/* Segmented Status Distribution + Real Punctuality Score */}
      {data && <DailyAnalyticsStrip stats={data.stats} />}

      {/* Tabel & Toolbar Terpadu */}
      <div className="surface-card overflow-hidden">
        <div className="flex flex-col gap-2.5 border-b border-zinc-100 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Search + Inline Status & Kantor Select + Selection */}
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-[190px] flex-1 sm:max-w-[240px]">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
              <Input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari nama / jabatan..."
                aria-label="Cari nama atau jabatan"
                className="h-11 rounded-[10px] bg-[#FAFAFA] pl-9 text-base lg:h-9 lg:text-sm"
              />
            </div>

            <Select
              value={statusFilter}
              onValueChange={(val) => {
                if (val) applyFilterChange(val, officeFilter);
              }}
            >
              <SelectTrigger
                aria-label="Filter status absensi"
                className="h-11 w-full rounded-[10px] border-[#D4D7DC] bg-white text-sm sm:w-auto sm:min-w-[168px] lg:h-9 lg:text-xs"
              >
                <SelectValue>{selectedStatusLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {filterTabs.map((tab) => (
                  <SelectItem key={tab.value} value={tab.value}>
                    {tab.label} ({tab.count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {data?.offices && data.offices.length > 0 && (
              <Select
                value={officeFilter}
                onValueChange={(val) => {
                  if (val) applyFilterChange(statusFilter, val);
                }}
              >
                <SelectTrigger
                  aria-label="Filter kantor"
                  className="h-11 w-full rounded-[10px] border-[#D4D7DC] bg-white text-sm sm:w-auto sm:min-w-[180px] lg:h-9 lg:text-xs"
                >
                  <MapPin className="size-3.5 shrink-0 text-[#6B7280]" />
                  <SelectValue>{selectedOfficeLabel}</SelectValue>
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

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => applyFilterChange('all', 'all')}
                className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-medium text-[#2A58EF] transition-colors hover:bg-[#ECF0FE]"
              >
                Reset
              </button>
            )}

            {selectedIds.size > 0 && (
              <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#ECF0FE] px-3 text-xs font-medium text-[#2A58EF]">
                {selectedIds.size} dipilih
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  aria-label="Batalkan pilihan baris"
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-black/10"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>

          {/* Right: Date Stepper + Hari Ini + Refresh */}
          <div className="flex w-full items-center gap-2 lg:w-auto lg:shrink-0">
            <div className="flex h-11 min-w-0 flex-1 items-center overflow-hidden rounded-full border border-[#D4D7DC] bg-white lg:h-9 lg:flex-none">
              <button
                type="button"
                disabled={!activeDateStr}
                onClick={() => {
                  applyFilterChange(
                    statusFilter,
                    officeFilter,
                    shiftIsoDate(activeDateStr, -1)
                  );
                }}
                title="Hari sebelumnya"
                aria-label="Hari sebelumnya"
                className="flex h-11 w-10 shrink-0 items-center justify-center text-[#5F6368] hover:bg-[#F3F4F6] hover:text-[#232425] disabled:opacity-40 lg:h-9 lg:w-8"
              >
                <ChevronLeft className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
              </button>
              <div className="relative flex h-11 min-w-0 flex-1 items-center justify-center border-x border-zinc-200 bg-white px-2.5 lg:h-9 lg:min-w-[140px] lg:flex-none">
                <span className="pointer-events-none inline-flex items-center gap-1.5 text-xs font-medium tabular-nums text-[#232425]">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-[#5F6368]" />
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
                  onChange={(e) => {
                    applyFilterChange(statusFilter, officeFilter, e.target.value);
                  }}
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
                onClick={() => {
                  applyFilterChange(
                    statusFilter,
                    officeFilter,
                    shiftIsoDate(activeDateStr, 1)
                  );
                }}
                title="Hari berikutnya"
                aria-label="Hari berikutnya"
                className="flex h-11 w-10 shrink-0 items-center justify-center text-[#5F6368] hover:bg-[#F3F4F6] hover:text-[#232425] disabled:opacity-40 lg:h-9 lg:w-8"
              >
                <ChevronRight className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isViewingToday}
              onClick={() => {
                applyFilterChange(
                  statusFilter,
                  officeFilter,
                  data?.todayDate ?? ''
                );
              }}
              className="inline-flex h-11 shrink-0 rounded-full border-[#D4D7DC] bg-white px-3.5 text-xs font-medium whitespace-nowrap text-[#232425] hover:bg-[#F3F4F6] disabled:opacity-50 lg:h-9"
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
              className="inline-flex h-11 w-11 shrink-0 rounded-full border-[#D4D7DC] bg-white text-[#5F6368] hover:bg-[#F3F4F6] hover:text-[#232425] lg:h-9 lg:w-9"
            >
              <RefreshCw
                className={`h-4 w-4 lg:h-3.5 lg:w-3.5 ${
                  loading || refreshing ? 'animate-spin' : ''
                }`}
              />
            </Button>
          </div>
        </div>

        {/* Skeleton langsung tampil saat filter/tanggal berubah (BUG-08) */}
        {loading || filterPending ? (
          <div className="p-3 sm:p-4">
            <TableRowsSkeleton rows={5} cols={5} />
          </div>
        ) : data ? (
          <>
            <AttendanceTable
              rows={pagedRows}
              fallbackTimezone={fallbackTz}
              recentlyUpdatedIds={recentlyUpdatedIds}
              selectedIds={selectedIds}
              onToggleSelect={toggleSelectId}
              onToggleSelectAll={toggleSelectAllOnPage}
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={handleSort}
              hasActiveFilter={Boolean(
                search.trim() || statusFilter !== 'all' || officeFilter !== 'all'
              )}
              onResetFilters={() => {
                setSearch('');
                applyFilterChange('all', 'all');
              }}
              onPreviewPhoto={handlePreviewPhoto}
              onManualCheckIn={handleOpenManualCheckIn}
              onOverrideTime={handleOpenOverrideTime}
            />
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

      <OverrideTimeModal
        target={overrideTarget}
        fallbackTimezone={fallbackTz}
        checkInTime={overrideCheckInTime}
        checkOutTime={overrideCheckOutTime}
        note={overrideNote}
        submitting={overrideSubmitting}
        error={overrideError}
        onCheckInTimeChange={setOverrideCheckInTime}
        onCheckOutTimeChange={setOverrideCheckOutTime}
        onNoteChange={setOverrideNote}
        onSubmit={(e) => void handleSubmitOverrideTime(e)}
        onClose={() => {
          setOverrideTarget(null);
          setOverrideError(null);
        }}
      />

      <DailyDialogs
        exportOpen={exportOpen}
        onExportOpenChange={setExportOpen}
        exportFrom={exportFrom}
        onExportFromChange={setExportFrom}
        exportTo={exportTo}
        onExportToChange={setExportTo}
        onDownloadCsv={handleDownloadCsv}
        manualTarget={manualTarget}
        manualTime={manualTime}
        onManualTimeChange={setManualTime}
        manualNote={manualNote}
        onManualNoteChange={setManualNote}
        manualSubmitting={manualSubmitting}
        fallbackTimezone={fallbackTz}
        onCloseManual={() => setManualTarget(null)}
        onSubmitManualCheckIn={handleSubmitManualCheckIn}
        correctionsOpen={correctionsOpen}
        onCorrectionsOpenChange={setCorrectionsOpen}
        correctionsLoading={correctionsLoading}
        correctionsItems={correctionsItems}
        activeDateLabel={activeDateLabel}
      />
    </div>
  );
}
