'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { cn } from 'cn';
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
import { PaginationBar } from '@/components/ui/pagination-bar';
import { TableRowsSkeleton } from '@/components/ui/skeleton';
import {
  SortableTableHead,
  type SortDirection,
} from '@/components/ui/sortable-table-head';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import {
  EmployeeFormModal,
  type OfficeOption,
} from '@/features/admin/components/EmployeeFormModal';
import { useRealtimeAttendance } from '@/features/admin/hooks/useRealtimeAttendance';
import {
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
} from '@/lib/attendance/personName';
import { formatShortDateId } from '@/lib/date/timeHelper';
import type { ApiResponse, EmployeeAdmin } from '@/types/attendance';

type EmployeeSortKey = 'name' | 'office' | 'locationRule' | 'status';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function EmployeesManagerClient() {
  const toast = useToast();
  const [employees, setEmployees] = useState<EmployeeAdmin[]>([]);
  const [offices, setOffices] = useState<OfficeOption[]>([]);
  const [officeAssignmentSupported, setOfficeAssignmentSupported] =
    useState(true);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<EmployeeSortKey>('name');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] =
    useState<EmployeeAdmin | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<EmployeeAdmin | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const fetchEmployees = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/employees?includeMeta=1', {
        cache: 'no-store',
      });
      const json = (await res.json()) as ApiResponse<
        | EmployeeAdmin[]
        | {
            employees: EmployeeAdmin[];
            offices: OfficeOption[];
            officeAssignmentSupported: boolean;
          }
      >;
      if (!res.ok || !json.success || !json.data) {
        setError(json.error ?? 'Gagal memuat daftar anggota.');
        return;
      }
      if (Array.isArray(json.data)) {
        setEmployees(json.data);
      } else {
        setEmployees(json.data.employees);
        setOffices(json.data.offices);
        setOfficeAssignmentSupported(json.data.officeAssignmentSupported);
      }
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchEmployees();
      if (new URLSearchParams(window.location.search).get('action') === 'add') {
        setEditingEmployee(null);
        setModalOpen(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchEmployees]);

  const handleRealtimeRefresh = useCallback(() => {
    void fetchEmployees();
  }, [fetchEmployees]);

  useRealtimeAttendance({
    activeDate: '',
    enabled: true,
    onChangeDetected: handleRealtimeRefresh,
  });

  const officeNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of offices) {
      map.set(o.id, o.name);
    }
    return map;
  }, [offices]);

  const resolveDisplayOffice = useCallback(
    (emp: EmployeeAdmin): string | null => {
      if (emp.detected_office_name) return emp.detected_office_name;
      if (emp.office_id) return officeNameById.get(emp.office_id) ?? null;
      return null;
    },
    [officeNameById]
  );

  const summaryCounts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let exempt = 0;
    for (const emp of employees) {
      if (emp.is_active) active += 1;
      else inactive += 1;
      if (emp.geofence_exempt) exempt += 1;
    }
    return { total: employees.length, active, inactive, exempt };
  }, [employees]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? employees.filter((emp) => {
          const officeLabel = resolveDisplayOffice(emp)?.toLowerCase() ?? '';
          return (
            emp.full_name.toLowerCase().includes(q) ||
            emp.position.toLowerCase().includes(q) ||
            officeLabel.includes(q)
          );
        })
      : [...employees];

    const factor = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'name':
          cmp = a.full_name.localeCompare(b.full_name, 'id');
          break;
        case 'office': {
          const offA = resolveDisplayOffice(a) ?? '\uffff';
          const offB = resolveDisplayOffice(b) ?? '\uffff';
          cmp = offA.localeCompare(offB, 'id');
          break;
        }
        case 'locationRule':
          cmp = Number(Boolean(b.geofence_exempt)) - Number(Boolean(a.geofence_exempt));
          break;
        case 'status':
          cmp = Number(b.is_active) - Number(a.is_active);
          break;
      }
      if (cmp === 0) {
        cmp = a.full_name.localeCompare(b.full_name, 'id');
      }
      return cmp * factor;
    });

    return list;
  }, [employees, resolveDisplayOffice, search, sortDir, sortKey]);

  const handleSort = (nextKey: EmployeeSortKey) => {
    if (sortKey === nextKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(nextKey);
      setSortDir('asc');
    }
    setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedEmployees = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredAndSorted.slice(start, start + pageSize);
  }, [filteredAndSorted, pageSize, safePage]);

  const handleToggleActive = async (emp: EmployeeAdmin) => {
    setError(null);
    try {
      const res = await fetch('/api/admin/employees', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: emp.id,
          isActive: !emp.is_active,
          expectedUpdatedAt: emp.updated_at,
        }),
      });
      const json = (await res.json()) as ApiResponse<EmployeeAdmin>;
      if (!res.ok || !json.success) {
        const msg = json.error ?? 'Gagal mengubah status anggota.';
        setError(msg);
        toast.error(msg);
        if (res.status === 409) await fetchEmployees();
        return;
      }
      toast.success(
        `${emp.full_name} berhasil ${!emp.is_active ? 'diaktifkan' : 'dinonaktifkan'}.`
      );
      await fetchEmployees();
    } catch {
      setError('Gagal terhubung ke server.');
      toast.error('Gagal terhubung ke server.');
    }
  };

  const handleToggleGeofence = async (emp: EmployeeAdmin) => {
    setError(null);
    const nextExempt = !emp.geofence_exempt;
    try {
      const res = await fetch('/api/admin/employees', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: emp.id,
          geofenceExempt: nextExempt,
          expectedUpdatedAt: emp.updated_at,
        }),
      });
      const json = (await res.json()) as ApiResponse<EmployeeAdmin>;
      if (!res.ok || !json.success) {
        const msg = json.error ?? 'Gagal mengubah aturan lokasi anggota.';
        setError(msg);
        toast.error(msg);
        if (res.status === 409) await fetchEmployees();
        return;
      }
      toast.success(
        `${emp.full_name} diatur menjadi ${nextExempt ? 'Bebas Lokasi (bisa absen dari mana saja)' : 'Wajib Area Kantor'}.`
      );
      await fetchEmployees();
    } catch {
      setError('Gagal terhubung ke server.');
      toast.error('Gagal terhubung ke server.');
    }
  };

  const requestDelete = (emp: EmployeeAdmin) => {
    setDeleteTarget(emp);
    setDeleteOpen(true);
  };

  const handleDelete = async () => {
    const emp = deleteTarget;
    if (!emp) return;
    setError(null);
    setDeleting(true);

    try {
      const res = await fetch(
        `/api/admin/employees?id=${encodeURIComponent(emp.id)}`,
        { method: 'DELETE' }
      );
      const json = (await res.json()) as ApiResponse<unknown>;
      if (!res.ok || !json.success) {
        const msg = json.error ?? 'Gagal menghapus anggota.';
        setError(msg);
        toast.error(msg);
        return;
      }
      toast.success(`${emp.full_name} berhasil dihapus.`);
      await fetchEmployees();
    } catch {
      setError('Gagal terhubung ke server.');
      toast.error('Gagal terhubung ke server.');
    } finally {
      setDeleting(false);
      setDeleteOpen(false);
    }
  };

  const renderActiveBadge = (isActive: boolean) =>
    isActive ? (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DEF0E0] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[#166B1D]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#269E2E]" />
        Aktif
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EDEDED] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[#55595E]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#5F6368]" />
        Nonaktif
      </span>
    );

  const renderGeofenceButton = (emp: EmployeeAdmin, compact = false) => (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(emp.geofence_exempt)}
      onClick={() => void handleToggleGeofence(emp)}
      title="Klik untuk ubah aturan lokasi (Area Kantor / Bebas Lokasi)"
      className={cn(
        'inline-flex items-center gap-2 rounded-full font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[#2A58EF]/40',
        compact ? 'min-h-8 px-2.5 text-xs' : 'min-h-11 px-3 py-1 text-xs',
        emp.geofence_exempt
          ? 'bg-[#ECF0FE] text-[#1D4ED8] ring-1 ring-[#2A58EF]/25 hover:bg-[#DCE4FD]'
          : 'border border-[#D4D7DC] bg-white text-[#232425] hover:bg-[#F3F4F6]'
      )}
    >
      <MapPin className="h-3.5 w-3.5 shrink-0" />
      <span>{emp.geofence_exempt ? 'Bebas Lokasi' : 'Area Kantor'}</span>
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors',
          emp.geofence_exempt ? 'justify-end bg-[#2A58EF]' : 'justify-start bg-[#D4D7DC]'
        )}
      >
        <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
      </span>
    </button>
  );

  const renderMobileActions = (emp: EmployeeAdmin) => (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setEditingEmployee(emp);
          setModalOpen(true);
        }}
        className="min-h-11 flex-1 border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
      >
        <Pencil className="mr-1.5 h-3.5 w-3.5" />
        Ubah
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void handleToggleActive(emp)}
        className="min-h-11 flex-1 border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
      >
        {emp.is_active ? (
          <>
            <UserX className="mr-1.5 h-3.5 w-3.5" />
            Nonaktifkan
          </>
        ) : (
          <>
            <UserCheck className="mr-1.5 h-3.5 w-3.5" />
            Aktifkan
          </>
        )}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => requestDelete(emp)}
        aria-label={`Hapus ${emp.full_name}`}
        title={`Hapus ${emp.full_name}`}
        className="size-11 shrink-0 border-zinc-200 bg-white p-0 text-red-700 hover:bg-red-50 hover:text-red-800"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );

  const renderDesktopIconActions = (emp: EmployeeAdmin) => (
    <div className="flex flex-wrap items-center justify-end gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setEditingEmployee(emp);
          setModalOpen(true);
        }}
        className="h-8 rounded-lg border-[#D4D7DC] bg-white px-2 text-xs font-medium text-[#232425] hover:bg-[#F3F4F6]"
      >
        <Pencil className="mr-1 h-3 w-3 text-[#5F6368]" />
        Ubah
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void handleToggleActive(emp)}
        className={cn(
          'h-8 rounded-lg border-[#D4D7DC] bg-white px-2 text-xs font-medium',
          emp.is_active
            ? 'text-[#55595E] hover:bg-[#FDF7DD] hover:text-[#B05500]'
            : 'text-[#166B1D] hover:bg-[#DEF0E0]'
        )}
      >
        {emp.is_active ? (
          <>
            <UserX className="mr-1 h-3 w-3" />
            Nonaktifkan
          </>
        ) : (
          <>
            <UserCheck className="mr-1 h-3 w-3" />
            Aktifkan
          </>
        )}
      </Button>
      <button
        type="button"
        onClick={() => requestDelete(emp)}
        title={`Hapus permanen ${emp.full_name}`}
        aria-label={`Hapus ${emp.full_name}`}
        className="inline-flex size-7 items-center justify-center rounded-lg border border-transparent text-[#5F6368] transition-colors outline-none hover:border-[#EA4604]/25 hover:bg-[#FEF1EB] hover:text-[#BF3500] focus-visible:ring-2 focus-visible:ring-[#BF3500]/30"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  const renderEmptyState = () => {
    const hasSearch = Boolean(search.trim());
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-10 text-center">
        <p className="text-sm text-zinc-600">
          {employees.length === 0
            ? 'Belum ada anggota yang terdaftar.'
            : hasSearch
              ? 'Tidak ada anggota yang cocok dengan pencarian.'
              : 'Belum ada data anggota yang sesuai.'}
        </p>
        {employees.length === 0 ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditingEmployee(null);
              setModalOpen(true);
            }}
            className="min-h-9 bg-zinc-950 text-xs font-semibold text-white hover:bg-zinc-800"
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Tambah Anggota Pertama
          </Button>
        ) : hasSearch ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSearch('');
              setPage(1);
            }}
            className="min-h-9 border-zinc-200 bg-white text-xs text-zinc-800 hover:bg-zinc-50"
          >
            Reset Filter
          </Button>
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl">
            Data Anggota
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-600">
            <span className="tabular-nums">
              {summaryCounts.total} anggota · {summaryCounts.active} aktif
              {summaryCounts.inactive > 0
                ? ` · ${summaryCounts.inactive} nonaktif`
                : ''}
            </span>
            {summaryCounts.exempt > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-xs font-medium text-sky-700 tabular-nums">
                <MapPin className="h-3 w-3 shrink-0" />
                {summaryCounts.exempt} bebas lokasi
              </span>
            )}
          </div>
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditingEmployee(null);
            setModalOpen(true);
          }}
          className="min-h-10 w-full rounded-lg bg-zinc-950 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-zinc-800 sm:min-h-9 sm:w-auto"
        >
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Tambah Anggota
        </Button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-col gap-2.5 border-b border-zinc-100 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <div className="relative w-full sm:max-w-[280px]">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#5F6368]" />
            <Input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama, jabatan, kantor..."
              aria-label="Cari nama atau jabatan"
              className="h-11 rounded-full bg-[#FAFAFA] pl-9 text-base lg:h-9 lg:text-sm"
            />
          </div>

          <span className="text-xs font-medium tabular-nums text-[#5F6368]">
            {filteredAndSorted.length} anggota ditampilkan
          </span>
        </div>

        {error && (
          <div className="m-4 rounded-xl border border-[#EA4604]/25 bg-[#FEF1EB] p-3.5 text-sm text-[#BF3500]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="p-4">
            <TableRowsSkeleton rows={5} cols={5} />
          </div>
        ) : (
          <>
            {/* Mobile & Tablet Cards (< 1024px) */}
            <div className="divide-y divide-zinc-100 md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-4 lg:hidden">
              {filteredAndSorted.length === 0 ? (
                <div className="col-span-full">{renderEmptyState()}</div>
              ) : (
                pagedEmployees.map((emp) => {
                  const displayOffice = resolveDisplayOffice(emp);
                  return (
                    <div
                      key={emp.id}
                      className="space-y-3 p-4 md:rounded-xl md:border md:border-zinc-200/80 md:bg-zinc-50/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold break-words text-zinc-950">
                            {emp.full_name}
                          </p>
                          {isEmployeePositionUnset(emp.position) ? (
                            <p className="text-xs font-medium text-amber-700">
                              {needsEmployeeFullNameInput(
                                emp.full_name,
                                emp.position
                              )
                                ? 'Belum isi nama lengkap & jabatan'
                                : 'Belum diisi (isi saat absen)'}
                            </p>
                          ) : (
                            <p className="text-xs text-zinc-600">
                              {emp.position}
                            </p>
                          )}
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-600">
                            <span>
                              Kantor:{' '}
                              <strong className="font-medium text-zinc-800">
                                {displayOffice ?? 'Belum ada riwayat'}
                              </strong>
                            </span>
                            {emp.required_start_date && (
                              <span>
                                Wajib:{' '}
                                <strong className="font-medium text-zinc-800">
                                  {formatShortDateId(emp.required_start_date)}
                                </strong>
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {renderActiveBadge(emp.is_active)}
                          {renderGeofenceButton(emp)}
                        </div>
                      </div>
                      {renderMobileActions(emp)}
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
                      className="w-[25%] pl-4"
                    />
                    <SortableTableHead
                      label="Kantor"
                      active={sortKey === 'office'}
                      direction={sortDir}
                      onSort={() => handleSort('office')}
                      className="w-[19%]"
                    />
                    <SortableTableHead
                      label="Aturan Lokasi"
                      active={sortKey === 'locationRule'}
                      direction={sortDir}
                      onSort={() => handleSort('locationRule')}
                      className="w-[18%]"
                    />
                    <SortableTableHead
                      label="Status"
                      active={sortKey === 'status'}
                      direction={sortDir}
                      onSort={() => handleSort('status')}
                      className="w-[11%]"
                    />
                    <TableHead className="h-10 w-[27%] pr-4 text-right text-[13px] font-medium whitespace-nowrap text-zinc-500">
                      Aksi
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredAndSorted.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="p-0">
                        {renderEmptyState()}
                      </TableCell>
                    </TableRow>
                  ) : (
                    pagedEmployees.map((emp) => {
                      const displayOffice = resolveDisplayOffice(emp);
                      const positionUnset = isEmployeePositionUnset(emp.position);
                      return (
                        <TableRow
                          key={emp.id}
                          className="border-b border-zinc-100/90 transition-colors hover:bg-zinc-50/70"
                        >
                          <TableCell className="py-2.5 pl-4 overflow-hidden">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-xs font-semibold text-zinc-700">
                                {getInitials(emp.full_name)}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-semibold text-zinc-950">
                                  {emp.full_name}
                                </p>
                                <p
                                  className={cn(
                                    'truncate text-xs',
                                    positionUnset
                                      ? 'font-medium text-amber-700'
                                      : 'text-zinc-500'
                                  )}
                                >
                                  {positionUnset
                                    ? needsEmployeeFullNameInput(
                                        emp.full_name,
                                        emp.position
                                      )
                                      ? 'Belum isi nama lengkap & jabatan'
                                      : 'Belum diisi (isi saat absen)'
                                    : emp.position}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="py-2.5 overflow-hidden whitespace-normal">
                            <div className="min-w-0 space-y-0.5">
                              {displayOffice ? (
                                <span
                                  title={displayOffice}
                                  className="flex min-w-0 items-center gap-1 text-xs font-medium text-[#232425]"
                                >
                                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#5F6368]" />
                                  <span className="truncate">{displayOffice}</span>
                                </span>
                              ) : (
                                <p className="truncate text-xs text-[#5F6368]">
                                  Belum ada riwayat
                                </p>
                              )}
                              {emp.required_start_date && (
                                <p className="truncate text-xs tabular-nums text-zinc-500">
                                  Wajib: {formatShortDateId(emp.required_start_date)}
                                </p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="py-2.5 whitespace-normal">
                            {renderGeofenceButton(emp, true)}
                          </TableCell>
                          <TableCell className="py-2.5 whitespace-normal">
                            {renderActiveBadge(emp.is_active)}
                          </TableCell>
                          <TableCell className="py-2.5 pr-4 text-right whitespace-normal">
                            {renderDesktopIconActions(emp)}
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
              totalItems={filteredAndSorted.length}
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

      <EmployeeFormModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        editingEmployee={editingEmployee}
        offices={offices}
        officeAssignmentSupported={officeAssignmentSupported}
        onSaved={() => void fetchEmployees()}
      />

      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteOpen(open);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="rounded-2xl border-zinc-200/90 bg-white shadow-xl sm:max-w-sm"
        >
          <DialogHeader>
            <DialogTitle className="text-zinc-950">Hapus anggota?</DialogTitle>
            <DialogDescription className="text-zinc-500">
              {deleteTarget?.full_name} akan dihapus permanen. Jika sudah punya
              riwayat absen, gunakan Nonaktifkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setDeleteOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={deleting}
              onClick={() => void handleDelete()}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {deleting ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-1.5 h-4 w-4" />
              )}
              Hapus Permanen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
