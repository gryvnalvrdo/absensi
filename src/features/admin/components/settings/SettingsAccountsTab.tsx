'use client';

import { KeyRound, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export interface SettingsAdminAccountItem {
  userId: string;
  fullName: string;
  email: string;
  username: string | null;
  createdAt: string;
  isCurrentUser: boolean;
}

interface SettingsAccountsTabProps {
  adminAccounts: SettingsAdminAccountItem[];
  onOpenChangePassword: () => void;
  onOpenAddAdmin: () => void;
  onRequestDeleteAdmin: (target: { userId: string; fullName: string }) => void;
}

export function SettingsAccountsTab({
  adminAccounts,
  onOpenChangePassword,
  onOpenAddAdmin,
  onRequestDeleteAdmin,
}: SettingsAccountsTabProps) {
  return (
    <div className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-zinc-500" />
          <h2 className="text-sm font-semibold text-zinc-950">Akun Admin</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenChangePassword}
            className="h-8 text-xs"
          >
            <KeyRound className="mr-1.5 h-3.5 w-3.5" />
            Ubah Kata Sandi
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenAddAdmin}
            className="h-8 text-xs"
          >
            <UserPlus className="mr-1.5 h-3.5 w-3.5" />
            Tambah Admin
          </Button>
        </div>
      </div>

      {adminAccounts.length === 0 ? (
        <p className="text-xs text-zinc-500">
          Belum ada data akun admin yang dimuat.
        </p>
      ) : (
        <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200/80">
          {adminAccounts.map((acc) => (
            <div
              key={acc.userId}
              className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-xs font-semibold text-zinc-950">
                    {acc.fullName}
                  </p>
                  {acc.isCurrentUser && (
                    <Badge className="border-emerald-200 bg-emerald-50 text-xs text-emerald-800 hover:bg-emerald-50">
                      Anda
                    </Badge>
                  )}
                </div>
                <p className="truncate text-xs text-zinc-600">
                  {acc.username
                    ? `username: ${acc.username} (${acc.email})`
                    : acc.email}
                </p>
              </div>

              {!acc.isCurrentUser && adminAccounts.length > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onRequestDeleteAdmin({
                      userId: acc.userId,
                      fullName: acc.fullName,
                    })
                  }
                  className="h-8 border-zinc-200 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" />
                  Hapus
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
