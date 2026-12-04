'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ClipboardList, LogOut, Users } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ADMIN_PORTAL_PATH } from '@/lib/constants';

const NAV_ITEMS = [
  { href: '/admin', label: 'Rekap Harian', icon: ClipboardList },
  { href: '/admin/anggota', label: 'Data Anggota', icon: Users },
] as const;

function getAdminInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AD';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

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
    <header className="sticky top-0 z-30 border-b border-stone-800/90 bg-[#161513]/95 text-stone-100 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-stone-700/80 bg-gradient-to-br from-stone-800 to-stone-950 font-mono text-xs font-bold tracking-wider text-stone-100 shadow-xs">
              HR
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight text-stone-100">
                Panel Admin Absensi
              </p>
              <p className="text-[11px] text-stone-400">
                Pemantauan Kehadiran Live
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={signingOut}
            onClick={() => void handleLogout()}
            className="border-stone-700 bg-transparent text-stone-200 hover:bg-stone-800 hover:text-white sm:hidden"
            aria-label="Keluar"
          >
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>

        <nav className="flex items-center gap-1 rounded-xl bg-stone-900/90 p-1 ring-1 ring-stone-800">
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
                className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-all sm:flex-none sm:text-sm ${
                  isActive
                    ? 'bg-[#F5F3EE] text-stone-900 shadow-xs'
                    : 'text-stone-400 hover:text-stone-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-3 sm:flex">
          <div className="flex items-center gap-2 rounded-full border border-stone-800 bg-stone-900/80 py-1 pr-3 pl-1.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-stone-700 font-mono text-[10px] font-semibold text-stone-100">
              {getAdminInitials(adminName)}
            </span>
            <span className="text-xs font-medium text-stone-300">
              {adminName}
            </span>
          </div>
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
