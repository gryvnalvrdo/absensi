'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ClipboardList, LogOut, Users } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ADMIN_PORTAL_PATH } from '@/lib/constants';

const NAV_ITEMS = [
  { href: '/admin', label: 'Rekap Absensi', icon: ClipboardList },
  { href: '/admin/anggota', label: 'Data Anggota', icon: Users },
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
    <header className="border-b border-stone-800 bg-[#181715] text-stone-100">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-700 bg-stone-900 font-mono text-xs font-bold tracking-wider text-stone-100">
              HR
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight text-stone-100">
                Panel Admin Absensi
              </p>
              <p className="text-xs text-stone-400">Masuk sebagai {adminName}</p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={signingOut}
            onClick={() => void handleLogout()}
            className="border-stone-700 bg-transparent text-stone-200 hover:bg-stone-800 hover:text-white sm:hidden"
          >
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>

        <nav className="flex items-center gap-1 rounded-lg bg-stone-900/90 p-1 ring-1 ring-stone-800">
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
                className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors sm:flex-none sm:text-sm ${
                  isActive
                    ? 'bg-stone-100 text-stone-900 shadow-xs'
                    : 'text-stone-400 hover:text-stone-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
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
            className="h-9 border-stone-700 bg-transparent text-stone-200 hover:bg-stone-800 hover:text-white"
          >
            <LogOut className="mr-1.5 h-3.5 w-3.5" />
            Keluar
          </Button>
        </div>
      </div>
    </header>
  );
}
