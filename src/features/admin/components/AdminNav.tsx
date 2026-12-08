'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CalendarRange,
  ClipboardList,
  ExternalLink,
  LogOut,
  Send,
  Settings,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ADMIN_PORTAL_PATH } from '@/lib/constants';

const ATTENDANCE_NAV_ITEMS = [
  { href: '/admin', label: 'Rekap Harian', shortLabel: 'Harian', icon: ClipboardList },
  { href: '/admin/bulanan', label: 'Rekap Bulanan', shortLabel: 'Bulanan', icon: CalendarRange },
] as const;

const MANAGEMENT_NAV_ITEMS = [
  { href: '/admin/anggota', label: 'Data Anggota', shortLabel: 'Anggota', icon: Users },
  { href: '/admin/telegram', label: 'Bot Telegram', shortLabel: 'Telegram', icon: Send },
  { href: '/admin/pengaturan', label: 'Pengaturan', shortLabel: 'Setelan', icon: Settings },
] as const;

const ALL_NAV_ITEMS = [...ATTENDANCE_NAV_ITEMS, ...MANAGEMENT_NAV_ITEMS] as const;

function getAdminInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'A';
  if (parts.length === 1) return parts[0]!.slice(0, 1).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

export function AdminNav({ adminName }: { adminName: string }) {
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } finally {
      // Navigasi penuh (bukan router.push) agar state klien dan cache router
      // halaman admin, termasuk isian form login sebelumnya, ikut dibuang.
      window.location.replace(ADMIN_PORTAL_PATH);
    }
  };

  return (
    <>
      {/* Sidebar Desktop */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[236px] lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-zinc-200/80 lg:bg-white">
        <div className="space-y-6 p-4">
          <Link href="/admin" className="flex items-center gap-3 px-1.5 pt-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand-logo.png"
              alt="Logo Absensi"
              className="h-8 w-8 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-zinc-950">
                Absensi
              </p>
              <p className="truncate text-[11px] font-medium text-zinc-400">
                Internal
              </p>
            </div>
          </Link>

          <div className="space-y-5">
            <div className="space-y-1.5">
              <p className="px-2.5 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                Kehadiran
              </p>
              <nav className="space-y-1">
                {ATTENDANCE_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    item.href === '/admin'
                      ? pathname === '/admin'
                      : pathname.startsWith(item.href);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                        isActive
                          ? 'bg-[#18181B] font-semibold text-white'
                          : 'font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 ${
                          isActive ? 'text-white' : 'text-zinc-400'
                        }`}
                      />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-1.5">
              <p className="px-2.5 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                Manajemen
              </p>
              <nav className="space-y-1">
                {MANAGEMENT_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname.startsWith(item.href);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                        isActive
                          ? 'bg-[#18181B] font-semibold text-white'
                          : 'font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 ${
                          isActive ? 'text-white' : 'text-zinc-400'
                        }`}
                      />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>
          </div>
        </div>

        <div className="space-y-2 border-t border-zinc-200/80 p-3">
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-950"
          >
            <span>Halaman Absen</span>
            <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
          </a>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200/70 bg-white px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#18181B] text-xs font-semibold text-white">
                {getAdminInitials(adminName)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-zinc-950">
                  {adminName}
                </p>
                <p className="text-[11px] text-zinc-400">Admin</p>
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
              className="h-8 w-8 shrink-0 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Header Mobile */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md lg:hidden">
        <div className="flex h-14 items-center justify-between px-4">
          <Link href="/admin" className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand-logo.png"
              alt="Logo Absensi"
              className="h-7 w-7 shrink-0 object-contain"
            />
            <span className="text-sm font-bold tracking-tight text-zinc-950">
              Absensi
            </span>
          </Link>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={signingOut}
            onClick={() => void handleLogout()}
            aria-label="Keluar"
            className="h-9 w-9 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Bottom Tab Mobile */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200/80 bg-white/95 px-1.5 pt-1.5 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
          {ALL_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/admin'
                ? pathname === '/admin'
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition-colors ${
                  isActive
                    ? 'bg-[#18181B] text-white'
                    : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
