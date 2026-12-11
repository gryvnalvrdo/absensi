'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  Pencil,
  Plus,
  Search,
  Smartphone,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { cn } from 'cn';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Badge } from '@/components/ui/badge';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { EmployeeFormModal } from '@/features/admin/components/EmployeeFormModal';
import { useRealtimeAttendance } from '@/features/admin/hooks/useRealtimeAttendance';
import {
  formatEmployeePositionLabel,
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
} from '@/lib/attendance/personName';
import type { ApiResponse, EmployeeAdmin } from '@/types/attendance';

export function EmployeesManagerClient() {
  const [employees, setEmployees] = useState<EmployeeAdmin[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] =
    useState<EmployeeAdmin | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<EmployeeAdmin | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [resetTarget, setResetTarget] = useState<EmployeeAdmin | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const fetchEmployees = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/employees', { cache: 'no-store' });
      const json = (await res.json()) as ApiResponse<EmployeeAdmin[]>;
      if (!res.ok || !json.success || !json.data) {
        setError(json.error ?? 'Gagal memuat daftar anggota.');
        return;
      }
      setEmployees(json.data);
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchEmployees();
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (emp) =>
        emp.full_name.toLowerCase().includes(q) ||
        emp.position.toLowerCase().includes(q)
    );
  }, [employees, search]);

  const handleToggleActive = async (emp: EmployeeAdmin) => {
    setActionMessage(null);
    setError(null);
    try {
      const res = await fetch('/api/admin/employees', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: emp.id, isActive: !emp.is_active }),
      });
      const json = (await res.json()) as ApiResponse<EmployeeAdmin>;
      if (!res.ok || !json.success) {
        setError(json.error ?? 'Gagal mengubah status anggota.');
        return;
      }
      setActionMessage(
        `${emp.full_name} berhasil ${!emp.is_active ? 'diaktifkan' : 'dinonaktifkan'}.`
      );
      await fetchEmployees();
    } catch {
      setError('Gagal terhubung ke server.');
    }
  };

  const requestDelete = (emp: EmployeeAdmin) => {
    setDeleteTarget(emp);
    setDeleteOpen(true);
  };

  const handleDelete = async () => {
    const emp = deleteTarget;
    if (!emp) return;
    setActionMessage(null);
    setError(null);
    setDeleting(true);

    try {
      const res = await fetch(
        `/api/admin/employees?id=${encodeURIComponent(emp.id)}`,
        { method: 'DELETE' }
      );
      const json = (await res.json()) as ApiResponse<unknown>;
      if (!res.ok || !json.success) {
        setError(json.error ?? 'Gagal menghapus anggota.');
        return;
      }
      setActionMessage(`${emp.full_name} berhasil dihapus.`);
      await fetchEmployees();
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setDeleting(false);
      setDeleteOpen(false);
    }
  };

  const requestResetDevice = (emp: EmployeeAdmin) => {
    setResetTarget(emp);
    setResetOpen(true);
  };

  const handleResetDevice = async () => {
    const emp = resetTarget;
    if (!emp) return;
    setActionMessage(null);
    setError(null);
    setResetting(true);

    try {
      const res = await fetch('/api/admin/employees', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: emp.id, resetDevice: true }),
      });
      const json = (await res.json()) as ApiResponse<EmployeeAdmin>;
      if (!res.ok || !json.success) {
        setError(json.error ?? 'Gagal mereset perangkat anggota.');
        return;
      }
      setActionMessage(
        `Perangkat ${emp.full_name} berhasil direset. Mereka dapat menghubungkan HP baru saat absen berikutnya.`
      );
      await fetchEmployees();
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setResetting(false);
      setResetOpen(false);
    }
  };

  const renderStatusBadge = (emp: EmployeeAdmin) => (
    <div className="flex flex-wrap items-center gap-1.5">
      {emp.is_active ? (
        <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-50">
          Aktif
        </Badge>
      ) : (
        <Badge variant="outline" className="border-zinc-300 text-zinc-500">
          Nonaktif
        </Badge>
      )}
      {emp.has_bound_device ? (
        <Badge
          variant="outline"
          className="border-sky-200 bg-sky-50 text-[11px] font-medium text-sky-800"
        >
          <Smartphone className="mr-1 h-3 w-3" />
          HP Terhubung
        </Badge>
      ) : emp.is_active ? (
        <Badge
          variant="outline"
          className="border-zinc-200 bg-zinc-50 text-[11px] font-medium text-zinc-600"
        >
          Belum Terhubung
        </Badge>
      ) : null}
    </div>
  );

  // Kartu (HP) memakai target sentuh 44px; tabel (md+) tetap ringkas.
  const renderActions = (emp: EmployeeAdmin, layout: 'card' | 'table') => {
    const isCard = layout === 'card';
    return (
      <div
        className={
          isCard
            ? 'grid grid-cols-2 gap-2'
            : 'inline-flex flex-wrap items-center justify-end gap-1.5'
        }
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setEditingEmployee(emp);
            setModalOpen(true);
          }}
          className={isCard ? 'min-h-11 w-full' : undefined}
        >
          <Pencil className="mr-1 h-3.5 w-3.5" />
          Ubah
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleToggleActive(emp)}
          className={isCard ? 'min-h-11 w-full' : undefined}
        >
          {emp.is_active ? (
            <>
              <UserX className="mr-1 h-3.5 w-3.5" />
              Nonaktifkan
            </>
          ) : (
            <>
              <UserCheck className="mr-1 h-3.5 w-3.5" />
              Aktifkan
            </>
          )}
        </Button>
        {emp.is_active && emp.has_bound_device && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => requestResetDevice(emp)}
            title={`Putuskan HP terhubung untuk ${emp.full_name}`}
            className={cn(
              'text-amber-700 hover:bg-amber-50 hover:text-amber-900',
              isCard && 'min-h-11 w-full'
            )}
          >
            <Smartphone className="mr-1 h-3.5 w-3.5" />
            Reset HP
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => requestDelete(emp)}
          aria-label={`Hapus ${emp.full_name}`}
          title={`Hapus ${emp.full_name}`}
          className={cn(
            'text-red-600 hover:bg-red-50 hover:text-red-700',
            isCard &&
              (emp.is_active && emp.has_bound_device
                ? 'min-h-11 w-full'
                : 'col-span-2 min-h-11 w-full')
          )}
        >
          <Trash2 className={cn('h-3.5 w-3.5', isCard && 'mr-1.5')} />
          {isCard ? 'Hapus' : null}
        </Button>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl">
          Data Anggota
        </h1>
        <Button
          type="button"
          onClick={() => {
            setEditingEmployee(null);
            setModalOpen(true);
          }}
          className="h-9 w-full rounded-lg bg-[#18181B] px-3.5 text-xs font-semibold text-white hover:bg-zinc-800 sm:w-auto"
        >
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Tambah Anggota
        </Button>
      </div>

      <div className="overflow-hidden rounded-xl border border-zinc-200/90 bg-white">
        <div className="border-b border-zinc-200/80 p-3.5">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau jabatan..."
              aria-label="Cari nama atau jabatan"
              className="h-9 border-zinc-200 bg-white pl-8 text-base sm:h-8 sm:text-xs"
            />
          </div>
        </div>

        {error && (
          <div className="m-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
            {error}
          </div>
        )}

        {actionMessage && (
          <div className="m-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900">
            {actionMessage}
          </div>
        )}

        {loading ? (
          <div className="p-10">
            <LoadingSpinner label="Memuat data..." />
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="divide-y divide-zinc-100 md:hidden">
              {filtered.length === 0 ? (
                <div className="p-8 text-center text-sm text-zinc-500">
                  Belum ada data anggota yang sesuai.
                </div>
              ) : (
                filtered.map((emp) => (
                  <div key={emp.id} className="space-y-3 p-4">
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
                          <p className="text-xs text-zinc-500">
                            {emp.position}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0">{renderStatusBadge(emp)}</div>
                    </div>
                    {renderActions(emp, 'card')}
                  </div>
                ))
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-zinc-200/80 bg-white hover:bg-white">
                    <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Nama
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Jabatan
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Status
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Aksi
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        className="py-8 text-center text-sm text-zinc-500"
                      >
                        Belum ada data anggota yang sesuai.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filtered.map((emp) => (
                      <TableRow
                        key={emp.id}
                        className="border-b border-zinc-100 hover:bg-zinc-50/70"
                      >
                        <TableCell className="font-semibold text-zinc-950">
                          {emp.full_name}
                        </TableCell>
                        <TableCell
                          className={
                            isEmployeePositionUnset(emp.position)
                              ? 'text-xs font-medium text-amber-700'
                              : 'text-zinc-600'
                          }
                        >
                          {isEmployeePositionUnset(emp.position)
                            ? needsEmployeeFullNameInput(
                                emp.full_name,
                                emp.position
                              )
                              ? 'Belum isi nama lengkap & jabatan'
                              : 'Belum diisi (isi saat absen)'
                            : emp.position}
                        </TableCell>
                        <TableCell>{renderStatusBadge(emp)}</TableCell>
                        <TableCell className="text-right">
                          {renderActions(emp, 'table')}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>

      <EmployeeFormModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        editingEmployee={editingEmployee}
        onSaved={() => void fetchEmployees()}
      />

      <Dialog
        open={resetOpen}
        onOpenChange={(open) => {
          if (!resetting) setResetOpen(open);
        }}
      >
        <DialogContent className="max-h-[92dvh] gap-0 overflow-y-auto rounded-2xl border border-zinc-200/90 bg-white p-0 shadow-xl sm:max-w-[400px]">
          <DialogHeader className="border-b border-zinc-100 px-5 pt-5 pb-4 pr-12">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-zinc-50">
                <Smartphone className="h-4 w-4 text-zinc-700" />
              </div>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-[15px] font-semibold tracking-tight text-zinc-950">
                  Reset HP terhubung?
                </DialogTitle>
                {resetTarget && (
                  <DialogDescription className="mt-0.5 truncate text-xs text-zinc-500">
                    {resetTarget.full_name} ·{' '}
                    {formatEmployeePositionLabel(resetTarget.position)}
                  </DialogDescription>
                )}
              </div>
            </div>
          </DialogHeader>

          <div className="px-5 py-4">
            <p className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3.5 text-xs leading-relaxed text-zinc-600">
              Ikatan perangkat saat ini akan dilepas supaya karyawan bisa
              memilih namanya lagi dan otomatis terhubung saat absen berikutnya
              di HP atau browser baru.
            </p>
          </div>

          <DialogFooter className="mx-0 mb-0 flex flex-col-reverse gap-2 rounded-b-2xl border-t border-zinc-100 bg-zinc-50/70 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={resetting}
              onClick={() => setResetOpen(false)}
              className="h-10 rounded-xl border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={resetting}
              onClick={() => void handleResetDevice()}
              className="h-10 rounded-xl bg-amber-600 px-4 text-xs font-semibold text-white shadow-xs hover:bg-amber-700"
            >
              {resetting ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Mereset...
                </>
              ) : (
                'Reset HP'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteOpen(open);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="border-zinc-200 bg-white sm:max-w-sm"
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
