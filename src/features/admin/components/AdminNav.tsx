'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ClipboardList,
  LogOut,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ADMIN_PORTAL_PATH } from '@/lib/constants';

const NAV_ITEMS = [
  { href: '/admin', label: 'Ringkasan & Log', icon: ClipboardList },
  { href: '/admin/anggota', label: 'Data Anggota', icon: Users },
  { href: '/admin/pengaturan', label: 'Pengaturan', icon: Settings },
] as const;

export function AdminNav({ adminName }: { adminName: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } finally {
      router.push(ADMIN_PORTAL_PATH);
      router.refresh();
    }
  };

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">
                Panel Admin Absensi
              </p>
              <p className="text-xs text-slate-500">Masuk sebagai {adminName}</p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={signingOut}
            onClick={() => void handleLogout()}
            className="sm:hidden"
          >
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>

        <nav className="flex flex-wrap items-center gap-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/admin'
                ? pathname === '/admin'
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors sm:text-sm ${
                  isActive
                    ? 'bg-blue-50 text-blue-800 ring-1 ring-blue-200'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 sm:flex">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={signingOut}
            onClick={() => void handleLogout()}
            className="h-9"
          >
            <LogOut className="mr-1.5 h-3.5 w-3.5" />
            Keluar
          </Button>
        </div>
      </div>
    </header>
  );
}
