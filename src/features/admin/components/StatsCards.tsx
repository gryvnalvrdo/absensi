import {
  CheckCircle2,
  Clock,
  FileCheck2,
  LogOut,
  UserCheck,
  Users,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import type { AdminDailyStats } from '@/types/attendance';

export function StatsCards({ stats }: { stats: AdminDailyStats }) {
  const items = [
    {
      label: 'Total Anggota Aktif',
      value: stats.totalActiveEmployees,
      icon: Users,
      tone: 'text-indigo-700 bg-indigo-50',
    },
    {
      label: 'Hadir Tepat Waktu',
      value: stats.presentOnTime,
      icon: CheckCircle2,
      tone: 'text-emerald-700 bg-emerald-50',
    },
    {
      label: 'Terlambat',
      value: stats.late,
      icon: Clock,
      tone: 'text-amber-700 bg-amber-50',
    },
    {
      label: 'Sudah Pulang',
      value: stats.checkedOut,
      icon: LogOut,
      tone: 'text-sky-700 bg-sky-50',
    },
    {
      label: 'Izin / Sakit',
      value: stats.excusedOrSick,
      icon: FileCheck2,
      tone: 'text-purple-700 bg-purple-50',
    },
    {
      label: 'Belum Absen Masuk',
      value: stats.notYetCheckedIn,
      icon: UserCheck,
      tone: 'text-rose-700 bg-rose-50',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Card key={item.label} className="border-slate-200 shadow-xs">
            <CardContent className="p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-500">
                  {item.label}
                </p>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${item.tone}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {item.value}
              </p>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
