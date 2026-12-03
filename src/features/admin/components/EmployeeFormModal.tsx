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
  const [pin, setPin] = useState('');
  const [clearPin, setClearPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (pin.trim().length > 0 && !/^\d{4}$/.test(pin.trim())) {
      setError('PIN harus terdiri dari tepat 4 digit angka.');
      return;
    }

    setSubmitting(true);
    try {
      const isEdit = Boolean(editingEmployee);
      const res = await fetch('/api/admin/employees', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isEdit
            ? {
                id: editingEmployee!.id,
                fullName: fullName.trim(),
                position: position.trim(),
                ...(pin.trim().length === 4 ? { pin: pin.trim() } : {}),
                ...(clearPin ? { clearPin: true } : {}),
              }
            : {
                fullName: fullName.trim(),
                position: position.trim(),
                ...(pin.trim().length === 4 ? { pin: pin.trim() } : {}),
              }
        ),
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
        <Label htmlFor="emp-position">Jabatan / Divisi</Label>
        <Input
          id="emp-position"
          value={position}
          onChange={(e) => setPosition(e.target.value)}
          placeholder="Contoh: Staf Operasional"
          required
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="emp-pin">
          PIN 4 Digit (Opsional
          {editingEmployee?.has_pin ? ' — Sudah Terpasang' : ''})
        </Label>
        <Input
          id="emp-pin"
          type="password"
          inputMode="numeric"
          maxLength={4}
          value={pin}
          disabled={clearPin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          placeholder={
            editingEmployee?.has_pin
              ? 'Kosongkan jika tidak ingin mengubah PIN'
              : '4 digit angka (opsional)'
          }
        />
        {editingEmployee?.has_pin && (
          <label className="flex items-center gap-2 pt-1 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={clearPin}
              onChange={(e) => setClearPin(e.target.checked)}
            />
            Hapus PIN anggota ini
          </label>
        )}
      </div>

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
          className="bg-indigo-600 text-white hover:bg-indigo-700"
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editingEmployee ? 'Ubah Data Anggota' : 'Tambah Anggota Baru'}
          </DialogTitle>
          <DialogDescription>
            Nama dan jabatan akan tampil di daftar pilihan halaman absensi.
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
