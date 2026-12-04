'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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

  const handleDelete = async (emp: EmployeeAdmin) => {
    setActionMessage(null);
    setError(null);
    if (
      !window.confirm(
        `Hapus permanen anggota "${emp.full_name}"? (Jika sudah punya riwayat absen, gunakan Nonaktifkan.)`
      )
    ) {
      return;
    }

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
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950">
            Data Anggota
          </h1>
          <p className="mt-0.5 text-sm text-zinc-500">
            Kelola daftar nama, jabatan, dan status aktif anggota.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditingEmployee(null);
            setModalOpen(true);
          }}
          className="h-10 bg-zinc-950 text-white hover:bg-zinc-800"
        >
          <Plus className="mr-1.5 h-4 w-4" />
          Tambah Anggota
        </Button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="border-b border-zinc-200/80 p-3.5 sm:px-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau jabatan..."
              className="h-9 border-zinc-200 bg-zinc-50/70 pl-9 focus:bg-white"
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
            <LoadingSpinner label="Memuat daftar anggota..." />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-b border-zinc-200/80 bg-zinc-50/80 hover:bg-zinc-50/80">
                <TableHead className="text-xs font-semibold text-zinc-500">
                  Nama Lengkap
                </TableHead>
                <TableHead className="text-xs font-semibold text-zinc-500">
                  Jabatan
                </TableHead>
                <TableHead className="text-xs font-semibold text-zinc-500">
                  Status
                </TableHead>
                <TableHead className="text-right text-xs font-semibold text-zinc-500">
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
                    <TableCell className="text-zinc-600">
                      {emp.position}
                    </TableCell>
                    <TableCell>
                      {emp.is_active ? (
                        <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-50">
                          Aktif
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="border-zinc-300 text-zinc-500"
                        >
                          Nonaktif
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setEditingEmployee(emp);
                            setModalOpen(true);
                          }}
                        >
                          <Pencil className="mr-1 h-3.5 w-3.5" />
                          Ubah
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleToggleActive(emp)}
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
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleDelete(emp)}
                          className="text-red-600 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
      </div>

      <EmployeeFormModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        editingEmployee={editingEmployee}
        onSaved={() => void fetchEmployees()}
      />
    </div>
  );
}
