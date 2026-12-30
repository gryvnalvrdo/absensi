'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bell,
  Clock,
  Search,
  Send,
  UserX,
} from 'lucide-react';
import { AdminCommandPalette } from '@/features/admin/components/AdminCommandPalette';
import type { AdminDailyStats, ApiResponse } from '@/types/attendance';

const AdminNameContext = createContext<string>('Admin');

export function AdminNameProvider({
  adminName,
  children,
}: {
  adminName: string;
  children: ReactNode;
}) {
  return (
    <AdminNameContext.Provider value={adminName}>
      {children}
    </AdminNameContext.Provider>
  );
}

export function useAdminName(): string {
  return useContext(AdminNameContext);
}

function getPageBreadcrumb(pathname: string): {
  title: string;
  section: string;
  sectionHref?: string;
} {
  if (pathname === '/admin') {
    return { section: 'Kehadiran', title: 'Rekap Harian' };
  }
  if (pathname.startsWith('/admin/bulanan')) {
    return { section: 'Kehadiran', sectionHref: '/admin', title: 'Rekap Bulanan' };
  }
  if (pathname.startsWith('/admin/anggota')) {
    return { section: 'Manajemen', title: 'Data Anggota' };
  }
  if (pathname.startsWith('/admin/telegram')) {
    return { section: 'Manajemen', title: 'Bot Telegram' };
  }
  if (pathname.startsWith('/admin/pengaturan')) {
    return { section: 'Sistem', title: 'Pengaturan' };
  }
  return { section: 'Ringkasan', title: 'Rekap' };
}

interface NotificationCounts {
  lateCount: number;
  absentCount: number;
  pendingTelegramCount: number;
}

export function AdminTopBar({ adminName }: { adminName: string }) {
  const pathname = usePathname();
  const [commandOpen, setCommandOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [counts, setCounts] = useState<NotificationCounts>({
    lateCount: 0,
    absentCount: 0,
    pendingTelegramCount: 0,
  });
  const notifRef = useRef<HTMLDivElement | null>(null);

  const crumb = getPageBreadcrumb(pathname);

  const loadNotificationCounts = useCallback(() => {
    void fetch('/api/admin/logs?page=1&pageSize=1', { cache: 'no-store' })
      .then((res) => res.json())
      .then(
        (
          json: ApiResponse<{
            stats?: AdminDailyStats;
            pendingTelegramCount?: number;
          }>
        ) => {
          if (json.success && json.data?.stats) {
            setCounts({
              lateCount: json.data.stats.lateCount ?? 0,
              absentCount: json.data.stats.absentCount ?? 0,
              pendingTelegramCount: json.data.pendingTelegramCount ?? 0,
            });
          }
        }
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(loadNotificationCounts, 150);
    return () => window.clearTimeout(timer);
  }, [loadNotificationCounts, pathname]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setNotifOpen(false);
      }
    };
    const handleOpenCommand = () => setCommandOpen(true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('admin:open-command-palette', handleOpenCommand);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('admin:open-command-palette', handleOpenCommand);
    };
  }, []);

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [notifOpen]);

  const totalAlerts =
    (counts.lateCount > 0 ? 1 : 0) +
    (counts.absentCount > 0 ? 1 : 0) +
    (counts.pendingTelegramCount > 0 ? 1 : 0);

  return (
    <>
      <div className="hidden lg:block lg:px-8 lg:pt-4">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          {/* Breadcrumb minimalis 2 bagian */}
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 items-center gap-2 text-[13px]"
          >
            {crumb.sectionHref ? (
              <Link
                href={crumb.sectionHref}
                className="truncate font-normal text-[#6B7280] transition-colors hover:text-[#18181B]"
              >
                {crumb.section}
              </Link>
            ) : (
              <span className="truncate font-normal text-[#6B7280]">
                {crumb.section}
              </span>
            )}
            <span aria-hidden="true" className="select-none text-zinc-300">
              /
            </span>
            <span className="truncate font-medium text-[#18181B]">
              {crumb.title}
            </span>
          </nav>

          {/* Search Pill & Real-Event Notification Bell */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="inline-flex h-9 min-w-[260px] items-center justify-between gap-3 rounded-full bg-white px-3.5 text-sm font-medium text-[#5F6368] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.03)] transition-colors hover:text-[#232425] focus-visible:ring-2 focus-visible:ring-[#2A58EF]/40 focus-visible:outline-none"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Cari anggota atau menu...</span>
              </span>
              <kbd className="rounded-md bg-[#EDEDED] px-1.5 py-0.5 text-xs font-medium text-[#55595E]">
                ⌘K
              </kbd>
            </button>

            <div ref={notifRef} className="relative">
              <button
                type="button"
                aria-label="Notifikasi perlu perhatian"
                aria-expanded={notifOpen}
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#5F6368] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.03)] transition-colors hover:text-[#232425] focus-visible:ring-2 focus-visible:ring-[#2A58EF]/40 focus-visible:outline-none"
              >
                <Bell className="h-4 w-4" />
                {totalAlerts > 0 && (
                  <span
                    aria-label={`${totalAlerts} hal perlu perhatian`}
                    className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#EA4604] ring-2 ring-white"
                  />
                )}
              </button>

              {notifOpen && (
                <div className="animate-in fade-in-0 zoom-in-95 absolute right-0 z-40 mt-2 w-80 rounded-2xl bg-white p-3 shadow-xl ring-1 ring-black/10 duration-150">
                  <div className="mb-2 flex items-center justify-between border-b border-zinc-100 pb-2">
                    <span className="text-sm font-semibold text-[#232425]">
                      Perlu Perhatian
                    </span>
                    <span className="text-xs text-[#5F6368]">{adminName}</span>
                  </div>

                  {totalAlerts === 0 ? (
                    <p className="px-2 py-4 text-center text-xs text-[#5F6368]">
                      Semua lancar hari ini — belum ada keterlambatan atau chat
                      Telegram menunggu persetujuan.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {counts.pendingTelegramCount > 0 && (
                        <Link
                          href="/admin/telegram"
                          onClick={() => setNotifOpen(false)}
                          className="flex items-start gap-2.5 rounded-xl bg-[#FDF7DD]/70 p-2.5 text-xs transition-colors hover:bg-[#FDF7DD]"
                        >
                          <Send className="mt-0.5 h-4 w-4 shrink-0 text-[#B05500]" />
                          <div>
                            <p className="font-semibold text-[#B05500]">
                              {counts.pendingTelegramCount} Chat Telegram Menunggu
                            </p>
                            <p className="mt-0.5 text-[#55595E]">
                              Tinjau &amp; setujui penerima laporan HR.
                            </p>
                          </div>
                        </Link>
                      )}
                      {counts.lateCount > 0 && (
                        <Link
                          href="/admin?status=late"
                          onClick={() => setNotifOpen(false)}
                          className="flex items-start gap-2.5 rounded-xl bg-[#FAFAFA] p-2.5 text-xs ring-1 ring-black/[0.06] transition-colors hover:bg-[#F3F4F6]"
                        >
                          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#B05500]" />
                          <div>
                            <p className="font-semibold text-[#232425]">
                              {counts.lateCount} Anggota Terlambat Hari Ini
                            </p>
                            <p className="mt-0.5 text-[#5F6368]">
                              Klik untuk menyaring daftar keterlambatan.
                            </p>
                          </div>
                        </Link>
                      )}
                      {counts.absentCount > 0 && (
                        <Link
                          href="/admin?status=absent"
                          onClick={() => setNotifOpen(false)}
                          className="flex items-start gap-2.5 rounded-xl bg-[#FAFAFA] p-2.5 text-xs ring-1 ring-black/[0.06] transition-colors hover:bg-[#F3F4F6]"
                        >
                          <UserX className="mt-0.5 h-4 w-4 shrink-0 text-[#EA4604]" />
                          <div>
                            <p className="font-semibold text-[#232425]">
                              {counts.absentCount} Anggota Belum Absen
                            </p>
                            <p className="mt-0.5 text-[#5F6368]">
                              Cek apakah perlu absen manual atau pengingat.
                            </p>
                          </div>
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <AdminCommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </>
  );
}
