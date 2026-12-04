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
  if (parts.length === 0) return 'HR';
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
    <>
      {/* Sidebar Desktop (Jakob's Law classic left SaaS sidebar) */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-zinc-200/80 lg:bg-white">
        <div className="space-y-6 p-4">
          <Link href="/admin" className="flex items-center gap-3 px-1.5 pt-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand-logo.png"
              alt="Logo Absensi HR"
              className="h-8 w-8 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-zinc-950">
                Absensi HR
              </p>
              <p className="truncate text-[11px] font-medium text-zinc-500">
                Panel Kehadiran
              </p>
            </div>
          </Link>

          <div className="space-y-1">
            <p className="px-2.5 pb-1 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
              Menu Utama
            </p>
            <nav className="space-y-1">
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
                    className={`relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                      isActive
                        ? 'bg-zinc-100 font-semibold text-zinc-950'
                        : 'font-medium text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-rose-600" />
                    )}
                    <Icon
                      className={`h-4 w-4 ${
                        isActive ? 'text-rose-600' : 'text-zinc-400'
                      }`}
                    />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>

        <div className="border-t border-zinc-200/80 p-3">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 font-mono text-[10px] font-semibold text-white">
                {getAdminInitials(adminName)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-zinc-900">
                  {adminName}
                </p>
                <p className="text-[10px] text-zinc-500">Administrator</p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={signingOut}
              onClick={() => void handleLogout()}
              title="Keluar"
              aria-label="Keluar"
              className="h-8 w-8 shrink-0 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-950"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Slim Top Header Mobile */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md lg:hidden">
        <div className="flex h-14 items-center justify-between px-4">
          <Link href="/admin" className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand-logo.png"
              alt="Logo Absensi HR"
              className="h-7 w-7 shrink-0 object-contain"
            />
            <div>
              <p className="text-sm font-bold tracking-tight text-zinc-950">
                Absensi HR
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <span className="hidden rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700 sm:inline-block">
              {adminName}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={signingOut}
              onClick={() => void handleLogout()}
              aria-label="Keluar"
              className="h-9 w-9 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      {/* Bottom Tab Bar Mobile */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200/80 bg-white/95 px-4 pt-1.5 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden">
        <div className="mx-auto grid max-w-md grid-cols-2 gap-2">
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
                className={`flex min-h-10 items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
