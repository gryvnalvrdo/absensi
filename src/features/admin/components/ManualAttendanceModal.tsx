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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { ApiResponse, EmployeePublic } from '@/types/attendance';

type ManualMode = 'manual_check_in' | 'manual_check_out' | 'excused' | 'sick';

interface ManualAttendanceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employees: EmployeePublic[];
  defaultDate: string;
  timezone?: string;
  initialEmployeeId?: string;
  initialMode?: ManualMode;
  onSaved: () => void;
}

function ManualAttendanceFormBody({
  employees,
  defaultDate,
  timezone,
  initialEmployeeId,
  initialMode,
  onOpenChange,
  onSaved,
}: {
  employees: EmployeePublic[];
  defaultDate: string;
  timezone?: string;
  initialEmployeeId?: string;
  initialMode: ManualMode;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [employeeId, setEmployeeId] = useState(
    initialEmployeeId ?? employees[0]?.id ?? ''
  );
  const [attendanceDate, setAttendanceDate] = useState(defaultDate);
  const [mode, setMode] = useState<ManualMode>(initialMode);
  const [time, setTime] = useState(
    initialMode === 'manual_check_out' ? '17:00' : '08:00'
  );
  const [adminNote, setAdminNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employeeId) {
      setError('Pilih anggota terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch('/api/admin/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId,
          attendanceDate,
          mode,
          time:
            mode === 'manual_check_in' || mode === 'manual_check_out'
              ? time
              : undefined,
          tz: timezone,
          adminNote: adminNote.trim() || undefined,
        }),
      });

      const json = (await res.json()) as ApiResponse<unknown>;
      if (!res.ok || !json.success) {
        setError(json.error ?? 'Gagal menyimpan catatan manual.');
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

  const selectedEmpName =
    employees.find((emp) => emp.id === employeeId)?.full_name ?? 'Pilih anggota';

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="space-y-1.5">
        <Label>Nama Anggota</Label>
        <Select
          value={employeeId}
          onValueChange={(val) => {
            if (val) setEmployeeId(val);
          }}
        >
          <SelectTrigger className="h-10 w-full">
            <SelectValue>{selectedEmpName}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {employees.map((emp) => (
              <SelectItem key={emp.id} value={emp.id}>
                {emp.full_name} ({emp.position})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="manual-date">Tanggal</Label>
          <Input
            id="manual-date"
            type="date"
            value={attendanceDate}
            onChange={(e) => setAttendanceDate(e.target.value)}
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label>Jenis Catatan</Label>
          <Select
            value={mode}
            onValueChange={(val) => {
              if (val) {
                const nextMode = val as ManualMode;
                setMode(nextMode);
                setTime(nextMode === 'manual_check_out' ? '17:00' : '08:00');
              }
            }}
          >
            <SelectTrigger className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="manual_check_in">
                Absen Masuk Manual
              </SelectItem>
              <SelectItem value="manual_check_out">
                Absen Pulang Manual
              </SelectItem>
              <SelectItem value="excused">Izin</SelectItem>
              <SelectItem value="sick">Sakit</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {(mode === 'manual_check_in' || mode === 'manual_check_out') && (
        <div className="space-y-1.5">
          <Label htmlFor="manual-time">
            {mode === 'manual_check_in' ? 'Jam Masuk' : 'Jam Pulang'}
          </Label>
          <Input
            id="manual-time"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            required
          />
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="manual-note">Keterangan (Opsional)</Label>
        <Textarea
          id="manual-note"
          value={adminNote}
          onChange={(e) => setAdminNote(e.target.value)}
          placeholder="Contoh: Kamera HP rusak, dinas luar, atau surat dokter"
          rows={2}
        />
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
            'Simpan Catatan'
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ManualAttendanceModal({
  open,
  onOpenChange,
  employees,
  defaultDate,
  timezone,
  initialEmployeeId,
  initialMode = 'manual_check_in',
  onSaved,
}: ManualAttendanceModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Catat Manual / Izin / Sakit</DialogTitle>
          <DialogDescription>
            Gunakan fitur ini jika anggota izin, sakit, atau mengalami kendala
            HP saat absen masuk/pulang.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <ManualAttendanceFormBody
            key={`${initialEmployeeId ?? 'any'}-${initialMode}-${defaultDate}`}
            employees={employees}
            defaultDate={defaultDate}
            timezone={timezone}
            initialEmployeeId={initialEmployeeId}
            initialMode={initialMode}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
