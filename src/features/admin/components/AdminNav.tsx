'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CalendarRange,
  ClipboardList,
  ExternalLink,
  LogOut,
  Menu,
  MoreHorizontal,
  PanelLeft,
  Search,
  Send,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';

const ATTENDANCE_NAV_ITEMS = [
  { href: '/admin', label: 'Rekap Harian', shortLabel: 'Harian', icon: ClipboardList },
  { href: '/admin/bulanan', label: 'Rekap Bulanan', shortLabel: 'Bulanan', icon: CalendarRange },
] as const;

const MANAGEMENT_NAV_ITEMS = [
  { href: '/admin/anggota', label: 'Data Anggota', shortLabel: 'Anggota', icon: Users },
  { href: '/admin/telegram', label: 'Bot Telegram', shortLabel: 'Telegram', icon: Send },
] as const;

const ALL_NAV_ITEMS = [
  ...ATTENDANCE_NAV_ITEMS,
  ...MANAGEMENT_NAV_ITEMS,
  { href: '/admin/pengaturan', label: 'Pengaturan', shortLabel: 'Pengaturan', icon: Settings },
] as const;

const PRIMARY_MOBILE_TABS = [
  { href: '/admin', label: 'Harian', icon: ClipboardList },
  { href: '/admin/bulanan', label: 'Bulanan', icon: CalendarRange },
  { href: '/admin/anggota', label: 'Anggota', icon: Users },
] as const;

const SIDEBAR_STORAGE_KEY = 'absensi:admin_sidebar_collapsed';

function getAdminInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'A';
  if (parts.length === 1) return parts[0]!.slice(0, 1).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

export function AdminNav({ adminName }: { adminName: string }) {
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [tabletDrawerOpen, setTabletDrawerOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1') {
          setCollapsed(true);
        }
      } catch {
        // Abaikan kegagalan storage
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!tabletDrawerOpen && !mobileMoreOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTabletDrawerOpen(false);
        setMobileMoreOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [mobileMoreOpen, tabletDrawerOpen]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Abaikan
      }
      return next;
    });
  };

  const handleLogout = async () => {
    setSigningOut(true);
    let redirectTo = '/';
    try {
      const res = await fetch('/api/admin/logout', { method: 'POST' });
      const json = (await res.json().catch(() => null)) as {
        data?: { redirectTo?: string };
      } | null;
      if (json?.data?.redirectTo) {
        redirectTo = json.data.redirectTo;
      }
    } finally {
      // Navigasi penuh (bukan router.push) agar state klien dan cache router
      // halaman admin, termasuk isian form login sebelumnya, ikut dibuang.
      window.location.replace(redirectTo);
    }
  };

  const isNavActive = (href: string) =>
    href === '/admin' ? pathname === '/admin' : pathname.startsWith(href);

  const isMoreRouteActive =
    pathname.startsWith('/admin/telegram') ||
    pathname.startsWith('/admin/pengaturan');

  return (
    <>
      {/* Sidebar Mengambang Desktop (>= 1024 px, berlabel sebagai bawaan) */}
      <aside
        aria-label="Sidebar navigasi admin"
        className={cn(
          'hidden lg:sticky lg:top-3 lg:my-3 lg:ml-3 lg:flex lg:h-[calc(100dvh-1.5rem)] lg:shrink-0 lg:flex-col lg:justify-between lg:rounded-[20px] lg:bg-white lg:shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.03)] lg:transition-[width] lg:duration-200',
          collapsed ? 'lg:w-[72px]' : 'lg:w-[236px]'
        )}
      >
        <div className={cn('space-y-6', collapsed ? 'p-2.5' : 'p-4')}>
          <div className="flex items-center justify-between gap-2 px-1 pt-1">
            <Link
              href="/admin"
              title="Absensi GMM"
              className="flex min-w-0 items-center gap-2.5"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand-logo.png"
                alt="Logo GMM"
                className="h-8 w-8 shrink-0 object-contain"
              />
              {!collapsed && (
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold tracking-tight text-[#232425]">
                    Absensi GMM
                  </p>
                  <p className="truncate text-xs font-medium text-[#5F6368]">
                    Internal HR
                  </p>
                </div>
              )}
            </Link>

            <button
              type="button"
              onClick={toggleCollapsed}
              title={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
              aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5F6368] transition-colors hover:bg-[#F3F4F6] hover:text-[#232425]"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-5">
            <div className="space-y-1.5">
              {!collapsed && (
                <p className="px-2.5 text-xs font-medium tracking-wide text-[#5F6368]">
                  Kehadiran
                </p>
              )}
              <nav aria-label="Navigasi kehadiran" className="space-y-1">
                {ATTENDANCE_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.href);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        'flex items-center rounded-[10px] text-sm transition-colors duration-150',
                        collapsed
                          ? 'h-10 justify-center px-0'
                          : 'gap-2.5 px-3 py-2',
                        active
                          ? 'bg-[#F2F3F5] font-medium text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]'
                          : 'font-medium text-[#55595E] hover:bg-[#F7F7F8] hover:text-[#18181B]'
                      )}
                    >
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0',
                          active ? 'text-[#18181B]' : 'text-[#5F6368]'
                        )}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-1.5">
              {!collapsed && (
                <p className="px-2.5 text-xs font-medium tracking-wide text-[#5F6368]">
                  Manajemen
                </p>
              )}
              <nav aria-label="Navigasi manajemen" className="space-y-1">
                {MANAGEMENT_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.href);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        'flex items-center rounded-[10px] text-sm transition-colors duration-150',
                        collapsed
                          ? 'h-10 justify-center px-0'
                          : 'gap-2.5 px-3 py-2',
                        active
                          ? 'bg-[#F2F3F5] font-medium text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]'
                          : 'font-medium text-[#55595E] hover:bg-[#F7F7F8] hover:text-[#18181B]'
                      )}
                    >
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0',
                          active ? 'text-[#18181B]' : 'text-[#5F6368]'
                        )}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </nav>
            </div>
          </div>
        </div>

        {/* Footer Sidebar: Pengaturan, Profil, Halaman Absen, & Keluar */}
        <div
          className={cn(
            'space-y-1.5 border-t border-zinc-100',
            collapsed ? 'p-2.5' : 'p-3'
          )}
        >
          <Link
            href="/admin/pengaturan"
            title={collapsed ? 'Pengaturan' : undefined}
            className={cn(
              'flex items-center rounded-[10px] text-sm transition-colors duration-150',
              collapsed ? 'h-10 justify-center px-0' : 'gap-2.5 px-3 py-2',
              isNavActive('/admin/pengaturan')
                ? 'bg-[#F2F3F5] font-medium text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]'
                : 'font-medium text-[#55595E] hover:bg-[#F7F7F8] hover:text-[#18181B]'
            )}
          >
            <Settings
              className={cn(
                'h-4 w-4 shrink-0',
                isNavActive('/admin/pengaturan')
                  ? 'text-[#18181B]'
                  : 'text-[#5F6368]'
              )}
            />
            {!collapsed && <span className="truncate">Pengaturan</span>}
          </Link>

          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            title={collapsed ? 'Halaman Absen' : undefined}
            className={cn(
              'flex items-center rounded-xl text-xs font-medium text-[#55595E] transition-colors hover:bg-[#F3F4F6] hover:text-[#232425]',
              collapsed
                ? 'h-9 justify-center px-0'
                : 'justify-between px-3 py-2'
            )}
          >
            {!collapsed && <span>Halaman Absen</span>}
            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#5F6368]" />
          </a>

          <div
            className={cn(
              'flex items-center rounded-xl bg-[#FAFAFA] ring-1 ring-black/[0.06]',
              collapsed ? 'justify-center p-1.5' : 'gap-2.5 px-2.5 py-2'
            )}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F2F3F5] text-xs font-semibold text-[#18181B] ring-1 ring-black/[0.08]">
              {getAdminInitials(adminName)}
            </span>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p
                  title={adminName}
                  className="truncate text-xs font-semibold text-[#232425]"
                >
                  {adminName}
                </p>
                <p className="text-xs text-[#5F6368]">Admin HR</p>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleLogout()}
            title={collapsed ? 'Keluar' : undefined}
            aria-label="Keluar"
            className={cn(
              'flex w-full items-center rounded-xl text-xs font-medium text-[#55595E] transition-colors hover:bg-[#FEF1EB] hover:text-[#BF3500] disabled:opacity-50',
              collapsed
                ? 'h-9 justify-center px-0'
                : 'justify-between px-3 py-2'
            )}
          >
            {!collapsed && <span>Keluar</span>}
            <LogOut className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      </aside>

      {/* Header Tablet & Mobile (< 1024 px) */}
      <header className="sticky top-0 z-30 border-b border-black/[0.08] bg-white/95 backdrop-blur-md lg:hidden">
        <div className="flex h-14 items-center justify-between gap-2 px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            {/* Tombol Drawer khusus Tablet (768–1023 px) */}
            <button
              type="button"
              onClick={() => setTabletDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="hidden h-11 w-11 items-center justify-center rounded-xl text-[#232425] transition-colors hover:bg-[#F3F4F6] md:inline-flex"
            >
              <Menu className="h-5 w-5" />
            </button>

            <Link href="/admin" className="flex min-w-0 items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand-logo.png"
                alt="Logo GMM"
                className="h-7 w-7 shrink-0 object-contain"
              />
              <span className="truncate text-sm font-bold tracking-tight text-[#232425]">
                Absensi GMM
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent('admin:open-command-palette'))
              }
              aria-label="Cari cepat"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#5F6368] transition-colors hover:bg-[#F3F4F6] hover:text-[#232425]"
            >
              <Search className="h-4 w-4" />
            </button>

            <div className="hidden items-center gap-2 md:flex">
              <span className="rounded-full bg-[#EDEDED] px-2.5 py-1 text-xs font-medium text-[#232425]">
                {adminName}
              </span>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={signingOut}
              onClick={() => void handleLogout()}
              aria-label="Keluar"
              className="min-h-11 gap-1.5 rounded-full px-3 text-xs font-semibold text-[#55595E] hover:bg-[#FEF1EB] hover:text-[#BF3500]"
            >
              <LogOut className="h-4 w-4" />
              <span>Keluar</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Navigation Drawer Tablet (768–1023 px) */}
      {tabletDrawerOpen && (
        <div className="fixed inset-0 z-50 hidden md:block lg:hidden">
          <div
            onClick={() => setTabletDrawerOpen(false)}
            className="animate-in fade-in-0 fixed inset-0 bg-black/25 backdrop-blur-[1px] duration-200"
          />
          <aside
            aria-label="Drawer navigasi tablet"
            className="animate-in slide-in-from-left fixed inset-y-0 left-0 flex w-72 flex-col justify-between bg-white p-4 shadow-2xl duration-200"
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                <div className="flex items-center gap-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/brand-logo.png"
                    alt="Logo GMM"
                    className="h-8 w-8 object-contain"
                  />
                  <div>
                    <p className="text-sm font-bold text-[#232425]">Absensi GMM</p>
                    <p className="text-xs text-[#5F6368]">{adminName}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTabletDrawerOpen(false)}
                  aria-label="Tutup menu"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#5F6368] hover:bg-[#F3F4F6] hover:text-[#232425]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <nav aria-label="Menu tablet" className="space-y-1.5">
                {ALL_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setTabletDrawerOpen(false)}
                      className={cn(
                        'flex min-h-11 items-center gap-3 rounded-[10px] px-3.5 py-2.5 text-sm font-medium transition-colors',
                        active
                          ? 'bg-[#F2F3F5] font-medium text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]'
                          : 'text-[#55595E] hover:bg-[#F7F7F8] hover:text-[#18181B]'
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-2 border-t border-zinc-100 pt-3">
              <a
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 items-center justify-between rounded-xl px-3.5 text-sm font-medium text-[#55595E] hover:bg-[#F3F4F6] hover:text-[#232425]"
              >
                <span>Halaman Absen Karyawan</span>
                <ExternalLink className="h-4 w-4 text-[#5F6368]" />
              </a>
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleLogout()}
                className="flex min-h-11 w-full items-center justify-between rounded-xl px-3.5 text-sm font-medium text-[#BF3500] hover:bg-[#FEF1EB] disabled:opacity-50"
              >
                <span>Keluar Panel Admin</span>
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Bottom Sheet "Lainnya" khusus Mobile (< 768 px) */}
      {mobileMoreOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            onClick={() => setMobileMoreOpen(false)}
            className="animate-in fade-in-0 fixed inset-0 bg-black/25 backdrop-blur-[1px] duration-200"
          />
          <div
            role="dialog"
            aria-label="Menu lainnya"
            className="animate-in slide-in-from-bottom fixed inset-x-0 bottom-0 rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl duration-200"
          >
            <div className="mb-3 flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F2F3F5] text-xs font-semibold text-[#18181B] ring-1 ring-black/[0.08]">
                  {getAdminInitials(adminName)}
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#232425]">
                    {adminName}
                  </p>
                  <p className="text-xs text-[#5F6368]">Menu Lainnya</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Tutup menu lainnya"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#5F6368] hover:bg-[#F3F4F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <Link
                href="/admin/telegram"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'flex min-h-12 items-center gap-3 rounded-[10px] px-3.5 text-sm font-medium',
                  isNavActive('/admin/telegram')
                    ? 'bg-[#F2F3F5] font-medium text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]'
                    : 'bg-[#FAFAFA] text-[#232425]'
                )}
              >
                <Send className="h-4 w-4 shrink-0" />
                <span>Bot Telegram</span>
              </Link>
              <Link
                href="/admin/pengaturan"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'flex min-h-12 items-center gap-3 rounded-[10px] px-3.5 text-sm font-medium',
                  isNavActive('/admin/pengaturan')
                    ? 'bg-[#F2F3F5] font-medium text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]'
                    : 'bg-[#FAFAFA] text-[#232425]'
                )}
              >
                <Settings className="h-4 w-4 shrink-0" />
                <span>Pengaturan Sistem</span>
              </Link>
              <a
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-12 items-center justify-between rounded-xl bg-[#FAFAFA] px-3.5 text-sm font-medium text-[#232425]"
              >
                <span>Buka Halaman Absen Karyawan</span>
                <ExternalLink className="h-4 w-4 text-[#5F6368]" />
              </a>
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleLogout()}
                className="flex min-h-12 w-full items-center justify-between rounded-xl bg-[#FEF1EB] px-3.5 text-sm font-semibold text-[#BF3500] disabled:opacity-50"
              >
                <span>Keluar Panel Admin</span>
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Tab 4-Menu Lega khusus Mobile (< 768 px, nol teks terpotong) */}
      <nav
        aria-label="Navigasi utama mobile"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-black/[0.08] bg-white/95 px-2 pt-1.5 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1.5">
          {PRIMARY_MOBILE_TABS.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex min-h-12 flex-col items-center justify-center gap-1 rounded-[10px] px-1 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'bg-[#F2F3F5] font-semibold text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]'
                    : 'text-[#55595E] hover:bg-[#F7F7F8]'
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileMoreOpen(true)}
            aria-expanded={mobileMoreOpen}
            className={cn(
              'flex min-h-12 flex-col items-center justify-center gap-1 rounded-[10px] px-1 py-1 text-xs font-medium transition-colors',
              isMoreRouteActive || mobileMoreOpen
                ? 'bg-[#F2F3F5] font-semibold text-[#18181B] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]'
                : 'text-[#55595E] hover:bg-[#F7F7F8]'
            )}
          >
            <MoreHorizontal className="h-4 w-4 shrink-0" />
            <span className="max-w-full truncate">Lainnya</span>
          </button>
        </div>
      </nav>
    </>
  );
}
