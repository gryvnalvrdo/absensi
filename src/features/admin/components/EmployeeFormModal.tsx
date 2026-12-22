'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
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
import { SettingToggleRow } from '@/components/ui/switch';
import type { ApiResponse, EmployeeAdmin } from '@/types/attendance';

interface EmployeeFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingEmployee: EmployeeAdmin | null;
  onSaved: () => void;
}

function EmployeeFormBody({
  editingEmployee,
  onOpenChange,
  onSaved,
}: {
  editingEmployee: EmployeeAdmin | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [fullName, setFullName] = useState(editingEmployee?.full_name ?? '');
  const [position, setPosition] = useState(editingEmployee?.position ?? '');
  const [requiredStartDate, setRequiredStartDate] = useState(
    editingEmployee?.required_start_date ?? ''
  );
  const [geofenceExempt, setGeofenceExempt] = useState(
    Boolean(editingEmployee?.geofence_exempt)
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const isEdit = Boolean(editingEmployee);
      const res = await fetch('/api/admin/employees', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingEmployee?.id,
          fullName: fullName.trim(),
          position: position.trim(),
          requiredStartDate: requiredStartDate || null,
          geofenceExempt,
        }),
      });

      const json = (await res.json()) as ApiResponse<EmployeeAdmin>;
      if (!res.ok || !json.success) {
        setError(json.error ?? 'Gagal menyimpan data anggota.');
        return;
      }

      onOpenChange(false);
      onSaved();
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="emp-fullname">Nama Lengkap</Label>
        <Input
          id="emp-fullname"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Contoh: Budi Santoso"
          required
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="emp-position">Jabatan / Divisi (Opsional)</Label>
        <Input
          id="emp-position"
          value={position}
          onChange={(e) => setPosition(e.target.value)}
          placeholder="Kosongkan agar diisi karyawan saat absen"
        />
        <p className="text-[11px] text-zinc-500">
          Boleh dikosongkan — karyawan akan diminta mengisi posisi sendiri saat
          absen pertama.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="emp-required-start">Mulai wajib absen (opsional)</Label>
        <Input
          id="emp-required-start"
          type="date"
          value={requiredStartDate}
          onChange={(e) => setRequiredStartDate(e.target.value)}
          aria-describedby="emp-required-start-help"
        />
        <p id="emp-required-start-help" className="text-[11px] text-zinc-500">
          {requiredStartDate ? 'Perubahan berlaku juga pada rekap sebelumnya.' :
            'Belum ditetapkan. Ketidakhadiran tidak dihitung sampai HR mengisi tanggal.'}
        </p>
      </div>

      <SettingToggleRow
        label="Bebas Lokasi Kantor"
        description="Izinkan anggota ini absen dari mana saja tanpa batas radius kantor."
        checked={geofenceExempt}
        onCheckedChange={setGeofenceExempt}
        checkedLabel="Bebas"
        uncheckedLabel="Area Kantor"
      />

      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-900">
          {error}
        </p>
      )}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
        >
          Batal
        </Button>
        <Button
          type="submit"
          disabled={submitting}
          className="bg-zinc-950 text-white hover:bg-zinc-800"
        >
          {submitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Menyimpan...
            </>
          ) : (
            'Simpan'
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function EmployeeFormModal({
  open,
  onOpenChange,
  editingEmployee,
  onSaved,
}: EmployeeFormModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-zinc-200 bg-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-zinc-950">
            {editingEmployee ? 'Ubah Data Anggota' : 'Tambah Anggota Baru'}
          </DialogTitle>
          <DialogDescription className="text-zinc-500">
            Simpan nama dan jabatan anggota untuk pencatatan absensi.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <EmployeeFormBody
            key={editingEmployee?.id ?? 'new'}
            editingEmployee={editingEmployee}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
