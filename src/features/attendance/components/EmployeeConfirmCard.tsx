'use client';

import { ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  formatEmployeePositionLabel,
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
} from '@/lib/attendance/personName';
import type { EmployeePublic } from '@/types/attendance';

interface EmployeeConfirmCardProps {
  employee: EmployeePublic;
  onCancel: () => void;
  onConfirm: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function EmployeeConfirmCard({
  employee,
  onCancel,
  onConfirm,
}: EmployeeConfirmCardProps) {
  const needsPos =
    employee.needs_position || isEmployeePositionUnset(employee.position);
  const needsFullName =
    employee.needs_full_name ||
    needsEmployeeFullNameInput(employee.full_name, employee.position);

  const subtitle = needsPos
    ? needsFullName
      ? 'Lengkapi nama lengkap & jabatan saat absen'
      : 'Lengkapi jabatan saat absen'
    : formatEmployeePositionLabel(employee.position);

  return (
    <div className="space-y-3.5 rounded-2xl border border-zinc-200/90 bg-zinc-50/70 p-4">
      {/* 1. Identity */}
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-950 text-xs font-bold text-white">
          {getInitials(employee.full_name)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-zinc-950">
            {employee.full_name}
          </p>
          <p
            className={`truncate text-xs ${
              needsPos ? 'font-medium text-amber-700' : 'text-zinc-500'
            }`}
          >
            {subtitle}
          </p>
        </div>
      </div>

      {/* 2. Short info or conflict alert */}
      {employee.bound_to_other_device ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs leading-relaxed text-red-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>
            Nama ini sudah terhubung dengan HP lain. Hubungi Admin untuk{' '}
            <strong>Reset HP</strong> jika Anda berganti perangkat.
          </span>
        </div>
      ) : (
        <p className="rounded-xl border border-zinc-200/80 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-zinc-600">
          Setelah absen pertama, HP ini otomatis terhubung ke akun Anda agar
          tidak salah pilih lagi.
        </p>
      )}

      {/* 3. Clear Actions */}
      {employee.bound_to_other_device ? (
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          className="min-h-11 w-full rounded-xl border-zinc-200 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
        >
          Cari Ulang
        </Button>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            className="min-h-11 rounded-xl border-zinc-200 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            Bukan Saya
          </Button>
          <Button
            type="button"
            onClick={onConfirm}
            className="min-h-11 rounded-xl bg-zinc-950 text-xs font-semibold text-white shadow-xs hover:bg-zinc-800"
          >
            Ya, Ini Saya
          </Button>
        </div>
      )}
    </div>
  );
}
