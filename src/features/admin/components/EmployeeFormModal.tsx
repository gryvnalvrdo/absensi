'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DateInputId } from '@/components/ui/date-input-id';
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
import { SettingToggleRow } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast';
import { useBeforeUnloadGuard } from '@/hooks/useUnsavedGuard';
import type { ApiResponse, EmployeeAdmin } from '@/types/attendance';

export interface OfficeOption {
  id: string;
  name: string;
  enabled: boolean;
}

interface EmployeeFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingEmployee: EmployeeAdmin | null;
  offices?: OfficeOption[];
  officeAssignmentSupported?: boolean;
  onSaved: () => void;
}

function EmployeeFormBody({
  editingEmployee,
  offices = [],
  officeAssignmentSupported = true,
  onOpenChange,
  onSaved,
}: {
  editingEmployee: EmployeeAdmin | null;
  offices?: OfficeOption[];
  officeAssignmentSupported?: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [fullName, setFullName] = useState(editingEmployee?.full_name ?? '');
  const [position, setPosition] = useState(editingEmployee?.position ?? '');
  const [requiredStartDate, setRequiredStartDate] = useState(
    editingEmployee?.required_start_date ?? ''
  );
  const [officeId, setOfficeId] = useState<string>(
    editingEmployee?.office_id ?? ''
  );
  const [geofenceExempt, setGeofenceExempt] = useState(
    Boolean(editingEmployee?.geofence_exempt)
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDirty =
    fullName !== (editingEmployee?.full_name ?? '') ||
    position !== (editingEmployee?.position ?? '') ||
    requiredStartDate !== (editingEmployee?.required_start_date ?? '') ||
    officeId !== (editingEmployee?.office_id ?? '') ||
    geofenceExempt !== Boolean(editingEmployee?.geofence_exempt);
  useBeforeUnloadGuard(isDirty || submitting);

  const selectedOfficeName =
    offices.find((o) => o.id === officeId)?.name ??
    'Otomatis dari GPS saat absen';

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
          ...(isEdit && editingEmployee?.updated_at
            ? { expectedUpdatedAt: editingEmployee.updated_at }
            : {}),
          fullName: fullName.trim(),
          position: position.trim(),
          requiredStartDate: requiredStartDate || null,
          ...(officeAssignmentSupported
            ? { officeId: officeId || null }
            : {}),
          geofenceExempt,
        }),
      });

      const json = (await res.json()) as ApiResponse<EmployeeAdmin>;
      if (!res.ok || !json.success) {
        setError(json.error ?? 'Gagal menyimpan data anggota.');
        return;
      }

      toast.success(
        isEdit
          ? `Data ${fullName.trim()} diperbarui.`
          : `${fullName.trim()} berhasil ditambahkan.`
      );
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
        <Label htmlFor="emp-fullname" className="text-xs font-medium text-zinc-700">
          Nama Lengkap
        </Label>
        <Input
          id="emp-fullname"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Contoh: Budi Santoso"
          className="h-9 border-zinc-200 bg-white text-sm"
          required
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="emp-position" className="text-xs font-medium text-zinc-700">
            Jabatan / Divisi (Opsional)
          </Label>
          <Input
            id="emp-position"
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            placeholder="Isi jabatan atau kosongkan"
            className="h-9 border-zinc-200 bg-white text-sm"
          />
          <p className="text-xs text-zinc-500">
            Jika kosong, karyawan mengisi saat absen pertama.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="emp-required-start" className="text-xs font-medium text-zinc-700">
            Mulai Wajib Absen (Opsional)
          </Label>
          <DateInputId
            id="emp-required-start"
            value={requiredStartDate}
            onChange={setRequiredStartDate}
            clearable
            ariaDescribedBy="emp-required-start-help"
          />
          <p id="emp-required-start-help" className="text-xs text-zinc-500">
            {requiredStartDate
              ? 'Berlaku juga pada rekap bulan berjalan.'
              : 'Belum diatur. Alpa dihitung setelah diisi.'}
          </p>
        </div>
      </div>

      {offices.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="emp-office-id" className="text-xs font-medium text-zinc-700">
            Kantor Tetap (Opsional)
          </Label>
          <Select
            value={officeId || '__auto__'}
            disabled={!officeAssignmentSupported}
            onValueChange={(v) => {
              if (v === '__auto__' || v === null) setOfficeId('');
              else setOfficeId(v);
            }}
          >
            <SelectTrigger
              id="emp-office-id"
              className="h-9 w-full border-zinc-200 bg-white text-xs"
            >
              <SelectValue>{selectedOfficeName}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__auto__">
                Otomatis dari GPS saat absen
              </SelectItem>
              {offices.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name}
                  {!o.enabled ? ' (Nonaktif)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!officeAssignmentSupported && (
            <p className="text-xs text-amber-700">
              Jalankan migrasi 007_wave2_employee_office.sql di Supabase untuk
              mengaktifkan pilihan kantor tetap.
            </p>
          )}
        </div>
      )}

      <div className="rounded-xl bg-zinc-50/80 p-1">
        <SettingToggleRow
          label="Bebas Lokasi Kantor"
          description="Izinkan anggota ini absen dari mana saja tanpa batas radius."
          checked={geofenceExempt}
          onCheckedChange={setGeofenceExempt}
          checkedLabel="Bebas"
          uncheckedLabel="Area Kantor"
        />
      </div>

      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-900">
          {error}
        </p>
      )}

      <DialogFooter className="border-t border-zinc-100 pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          className="border-zinc-200 text-zinc-700 hover:bg-zinc-50"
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
          ) : editingEmployee ? (
            'Simpan Perubahan'
          ) : (
            'Tambah Anggota'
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
  offices = [],
  officeAssignmentSupported = true,
  onSaved,
}: EmployeeFormModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl border-zinc-200/90 bg-white shadow-xl sm:max-w-lg">
        <DialogHeader className="border-b border-zinc-100 pb-3.5">
          <DialogTitle className="text-base font-semibold text-zinc-950">
            {editingEmployee ? 'Ubah Data Anggota' : 'Tambah Anggota Baru'}
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Atur profil, jadwal wajib, dan izin lokasi anggota.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <EmployeeFormBody
            key={editingEmployee?.id ?? 'new'}
            editingEmployee={editingEmployee}
            offices={offices}
            officeAssignmentSupported={officeAssignmentSupported}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
