import {
  CheckCircle2,
  Clock,
  FileCheck2,
  LogOut,
  UserX,
  Users,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import type { AdminDailyStats } from '@/types/attendance';

interface StatsCardsProps {
  stats: AdminDailyStats;
  activeFilter: string;
  onSelectFilter: (filterValue: string) => void;
}

export function StatsCards({
  stats,
  activeFilter,
  onSelectFilter,
}: StatsCardsProps) {
  const items = [
    {
      filter: 'all',
      label: 'Total Anggota',
      value: stats.totalActiveEmployees,
      icon: Users,
      tone: 'text-blue-700 bg-blue-50',
    },
    {
      filter: 'complete',
      label: 'Lengkap (Masuk & Pulang)',
      value: stats.completeCount,
      icon: CheckCircle2,
      tone: 'text-emerald-700 bg-emerald-50',
    },
    {
      filter: 'check_in_only',
      label: 'Masuk Saja (Blm Pulang)',
      value: stats.checkInOnlyCount,
      icon: Clock,
      tone: 'text-amber-700 bg-amber-50',
    },
    {
      filter: 'check_out_only',
      label: 'Pulang Saja (Tnp Masuk)',
      value: stats.checkOutOnlyCount,
      icon: LogOut,
      tone: 'text-rose-700 bg-rose-50',
    },
    {
      filter: 'excused_or_sick',
      label: 'Izin / Sakit',
      value: stats.excusedOrSick,
      icon: FileCheck2,
      tone: 'text-sky-700 bg-sky-50',
    },
    {
      filter: 'absent',
      label: 'Belum Absen',
      value: stats.absentCount,
      icon: UserX,
      tone: 'text-slate-700 bg-slate-100',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = activeFilter === item.filter;
        return (
          <button
            key={item.filter}
            type="button"
            onClick={() =>
              onSelectFilter(isActive && item.filter !== 'all' ? 'all' : item.filter)
            }
            className="text-left transition-transform active:scale-[0.99]"
          >
            <Card
              className={`h-full shadow-xs transition-colors ${
                isActive
                  ? 'border-blue-500 bg-blue-50/40 ring-1 ring-blue-300'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <CardContent className="p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-600">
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
          </button>
        );
      })}
    </div>
  );
}
