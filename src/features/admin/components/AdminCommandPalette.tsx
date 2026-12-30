'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CalendarRange,
  ClipboardList,
  ExternalLink,
  Search,
  Send,
  Settings,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { formatEmployeePositionLabel } from '@/lib/attendance/personName';
import type { ApiResponse, EmployeeAdmin } from '@/types/attendance';

interface AdminCommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface CommandActionItem {
  id: string;
  label: string;
  subtitle: string;
  category: 'Menu' | 'Aksi Cepat' | 'Anggota';
  href: string;
  external?: boolean;
  icon: 'daily' | 'monthly' | 'employees' | 'telegram' | 'settings' | 'security' | 'add' | 'external' | 'user';
}

const STATIC_COMMANDS: CommandActionItem[] = [
  {
    id: 'nav-daily',
    label: 'Rekap Harian',
    subtitle: 'Pantau kehadiran hari ini, terlambat, dan koreksi jam',
    category: 'Menu',
    href: '/admin',
    icon: 'daily',
  },
  {
    id: 'nav-monthly',
    label: 'Rekap Bulanan',
    subtitle: 'Grafik tren kehadiran, hari wajib, dan keterlambatan bulanan',
    category: 'Menu',
    href: '/admin/bulanan',
    icon: 'monthly',
  },
  {
    id: 'nav-employees',
    label: 'Data Anggota',
    subtitle: 'Kelola daftar anggota, cabang, dan izin Bebas Lokasi',
    category: 'Menu',
    href: '/admin/anggota',
    icon: 'employees',
  },
  {
    id: 'nav-telegram',
    label: 'Bot Telegram',
    subtitle: 'Penerima rekap, jadwal pagi/sore, dan kirim manual',
    category: 'Menu',
    href: '/admin/telegram',
    icon: 'telegram',
  },
  {
    id: 'nav-settings-general',
    label: 'Pengaturan Umum & Jadwal',
    subtitle: 'Jam masuk/pulang, hari libur nasional, dan nama kantor',
    category: 'Menu',
    href: '/admin/pengaturan?tab=general',
    icon: 'settings',
  },
  {
    id: 'nav-settings-locations',
    label: 'Pengaturan Batas Area Kantor (GPS)',
    subtitle: 'Koordinat kantor, radius meter, dan akurasi GPS',
    category: 'Menu',
    href: '/admin/pengaturan?tab=locations',
    icon: 'settings',
  },
  {
    id: 'nav-settings-notif',
    label: 'Pengaturan Notifikasi & Penyimpanan',
    subtitle: 'Pengingat Web Push & masa simpan foto absensi',
    category: 'Menu',
    href: '/admin/pengaturan?tab=notifications',
    icon: 'settings',
  },
  {
    id: 'act-change-pw',
    label: 'Ganti Kata Sandi / Akun & Keamanan',
    subtitle: 'Kelola akun admin dan perbarui kata sandi masuk',
    category: 'Aksi Cepat',
    href: '/admin/pengaturan?tab=accounts',
    icon: 'security',
  },
  {
    id: 'act-late-filter',
    label: 'Lihat Anggota Terlambat Hari Ini',
    subtitle: 'Buka Rekap Harian tersaring khusus keterlambatan',
    category: 'Aksi Cepat',
    href: '/admin?status=late',
    icon: 'daily',
  },
  {
    id: 'act-add-member',
    label: 'Tambah Anggota Baru',
    subtitle: 'Buka Data Anggota untuk menambahkan karyawan baru',
    category: 'Aksi Cepat',
    href: '/admin/anggota?action=add',
    icon: 'add',
  },
  {
    id: 'act-public-page',
    label: 'Buka Halaman Absen Karyawan',
    subtitle: 'Lihat tampilan absensi di tab baru',
    category: 'Aksi Cepat',
    href: '/',
    external: true,
    icon: 'external',
  },
];

function renderIcon(kind: CommandActionItem['icon']) {
  const cls = 'h-4 w-4 shrink-0 text-[#5F6368]';
  switch (kind) {
    case 'daily':
      return <ClipboardList className={cls} />;
    case 'monthly':
      return <CalendarRange className={cls} />;
    case 'employees':
      return <Users className={cls} />;
    case 'telegram':
      return <Send className={cls} />;
    case 'settings':
      return <Settings className={cls} />;
    case 'security':
      return <ShieldCheck className={cls} />;
    case 'add':
      return <UserPlus className={cls} />;
    case 'external':
      return <ExternalLink className={cls} />;
    case 'user':
      return <Users className="h-4 w-4 shrink-0 text-[#2A58EF]" />;
  }
}

export function AdminCommandPalette({
  open,
  onOpenChange,
}: AdminCommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [employees, setEmployees] = useState<EmployeeAdmin[]>([]);
  const [loadedEmployees, setLoadedEmployees] = useState(false);

  useEffect(() => {
    if (!open || loadedEmployees) return;
    let cancelled = false;
    void fetch('/api/admin/employees', { cache: 'no-store' })
      .then((res) => res.json())
      .then((json: ApiResponse<EmployeeAdmin[]>) => {
        if (!cancelled && json.success && Array.isArray(json.data)) {
          setEmployees(json.data);
          setLoadedEmployees(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loadedEmployees, open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedStatic = STATIC_COMMANDS.filter((item) => {
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });

    const employeeItems: CommandActionItem[] = q
      ? employees
          .filter(
            (e) =>
              e.full_name.toLowerCase().includes(q) ||
              e.position.toLowerCase().includes(q)
          )
          .slice(0, 6)
          .map((e) => ({
            id: `emp-${e.id}`,
            label: e.full_name,
            subtitle: `${formatEmployeePositionLabel(e.position)}${
              e.detected_office_name ? ` · ${e.detected_office_name}` : ''
            }`,
            category: 'Anggota',
            href: `/admin?search=${encodeURIComponent(e.full_name)}`,
            icon: 'user',
          }))
      : [];

    return [...employeeItems, ...matchedStatic].slice(0, 12);
  }, [employees, query]);

  const handleSelect = (item: CommandActionItem) => {
    onOpenChange(false);
    setQuery('');
    if (item.external) {
      window.open(item.href, '_blank', 'noopener,noreferrer');
    } else {
      router.push(item.href);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setQuery('');
      }}
    >
      <DialogContent className="gap-0 overflow-hidden rounded-2xl border border-black/[0.08] bg-white p-0 shadow-2xl sm:max-w-lg">
        <DialogTitle className="sr-only">Cari cepat menu atau anggota</DialogTitle>
        <DialogDescription className="sr-only">
          Ketik nama anggota, menu panel admin, atau aksi seperti ganti sandi.
        </DialogDescription>

        <div className="flex items-center gap-2 border-b border-zinc-100 px-4 py-3 pr-12">
          <Search className="h-4 w-4 shrink-0 text-[#5F6368]" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ketik nama anggota, menu, atau sandi..."
            className="h-9 border-0 bg-transparent px-1 text-base shadow-none focus-visible:ring-0 lg:text-sm"
          />
        </div>

        <div className="max-h-[60dvh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[#5F6368]">
              Tidak ada hasil yang cocok untuk &ldquo;{query}&rdquo;.
            </p>
          ) : (
            <div className="space-y-1">
              {results.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item)}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[#F3F4F6] focus-visible:bg-[#ECF0FE] focus-visible:outline-none"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FAFAFA] ring-1 ring-black/[0.06]">
                      {renderIcon(item.icon)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#232425]">
                        {item.label}
                      </p>
                      <p className="truncate text-xs text-[#5F6368]">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EDEDED] px-2 py-0.5 text-xs font-medium text-[#55595E]">
                    {item.category}
                    <ArrowRight className="h-3 w-3" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
