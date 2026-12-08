'use client';

import { useState } from 'react';
import { Eye, EyeOff, Loader2, ShieldPlus, UserPlus } from 'lucide-react';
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

export type AccountCreationKind = 'employee' | 'admin';

interface QuickAddAccountModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTab?: AccountCreationKind;
  onSaved?: (message: string, kind: AccountCreationKind) => void;
}

function QuickAddAccountBody({
  initialTab,
  onOpenChange,
  onSaved,
}: {
  initialTab: AccountCreationKind;
  onOpenChange: (open: boolean) => void;
  onSaved?: (message: string, kind: AccountCreationKind) => void;
}) {
  const [tab, setTab] = useState<AccountCreationKind>(initialTab);

  // Tab Anggota (Karyawan)
  const [empName, setEmpName] = useState('');
  const [empPosition, setEmpPosition] = useState('');

  // Tab Akun Admin
  const [adminName, setAdminName] = useState('');
  const [adminIdentifier, setAdminIdentifier] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (tab === 'employee') {
        const res = await fetch('/api/admin/employees', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: empName.trim(),
            position: empPosition.trim(),
          }),
        });
        const json = (await res.json()) as ApiResponse<EmployeeAdmin>;
        if (!res.ok || !json.success || !json.data) {
          setError(json.error ?? 'Gagal menambahkan anggota.');
          return;
        }
        const savedName = json.data.full_name;
        onOpenChange(false);
        onSaved?.(
          `Anggota "${savedName}" berhasil ditambahkan dan siap absen pertama.`,
          'employee'
        );
        return;
      }

      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: adminName.trim(),
          identifier: adminIdentifier.trim(),
          password: adminPassword,
        }),
      });
      const json = (await res.json()) as ApiResponse<{
        account: {
          userId: string;
          fullName: string;
          email: string;
          username: string | null;
        };
      }>;
      if (!res.ok || !json.success || !json.data) {
        setError(json.error ?? 'Gagal membuat akun admin.');
        return;
      }
      const loginLabel =
        json.data.account.username ?? json.data.account.email;
      onOpenChange(false);
      onSaved?.(
        `Akun Admin "${json.data.account.fullName}" (${loginLabel}) berhasil dibuat.`,
        'admin'
      );
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1">
        <button
          type="button"
          onClick={() => {
            setTab('employee');
            setError(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
            tab === 'employee'
              ? 'bg-white text-zinc-950 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-950'
          }`}
        >
          <UserPlus className="h-3.5 w-3.5" />
          Anggota (Karyawan)
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('admin');
            setError(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
            tab === 'admin'
              ? 'bg-white text-zinc-950 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-950'
          }`}
        >
          <ShieldPlus className="h-3.5 w-3.5" />
          Akun Admin
        </button>
      </div>

      {tab === 'employee' ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="quick-emp-name" className="text-xs">
              Nama Lengkap <span className="text-red-500">*</span>
            </Label>
            <Input
              id="quick-emp-name"
              value={empName}
              onChange={(e) => setEmpName(e.target.value)}
              placeholder="Contoh: Budi Santoso"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="quick-emp-pos" className="text-xs">
              Jabatan / Divisi (Opsional)
            </Label>
            <Input
              id="quick-emp-pos"
              value={empPosition}
              onChange={(e) => setEmpPosition(e.target.value)}
              placeholder="Kosongkan agar diisi karyawan saat absen"
            />
            <p className="text-[11px] text-zinc-500">
              Karyawan baru bisa memilih namanya saat absen pertama lalu HP
              otomatis terhubung.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="quick-admin-name" className="text-xs">
              Nama Lengkap Admin <span className="text-red-500">*</span>
            </Label>
            <Input
              id="quick-admin-name"
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              placeholder="Contoh: Admin Cabang Kotamobagu"
              minLength={2}
              maxLength={80}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="quick-admin-id" className="text-xs">
              Username atau Email <span className="text-red-500">*</span>
            </Label>
            <Input
              id="quick-admin-id"
              value={adminIdentifier}
              onChange={(e) => setAdminIdentifier(e.target.value)}
              placeholder="Contoh: admin2 atau admin@perusahaan.com"
              autoComplete="off"
              minLength={3}
              maxLength={120}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="quick-admin-pw" className="text-xs">
              Kata Sandi <span className="text-red-500">*</span>
            </Label>
            <div className="relative">
              <Input
                id="quick-admin-pw"
                type={showPassword ? 'text' : 'password'}
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                className="pr-10"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={
                  showPassword
                    ? 'Sembunyikan kata sandi'
                    : 'Tampilkan kata sandi'
                }
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-zinc-400 hover:text-zinc-800"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-900">
          {error}
        </p>
      )}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={submitting}
          onClick={() => onOpenChange(false)}
        >
          Batal
        </Button>
        <Button
          type="submit"
          disabled={submitting}
          className="bg-[#18181B] text-white hover:bg-zinc-800"
        >
          {submitting ? (
            <>
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              Menyimpan...
            </>
          ) : tab === 'employee' ? (
            'Tambah Anggota'
          ) : (
            'Buat Akun Admin'
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function QuickAddAccountModal({
  open,
  onOpenChange,
  defaultTab = 'employee',
  onSaved,
}: QuickAddAccountModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-zinc-200 bg-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-zinc-950">Tambah Akun Baru</DialogTitle>
          <DialogDescription className="text-zinc-500">
            Tambahkan anggota karyawan untuk absensi atau akun Admin pengelola
            dashboard.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <QuickAddAccountBody
            key={defaultTab}
            initialTab={defaultTab}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
