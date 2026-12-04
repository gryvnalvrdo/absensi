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
  const attendedCount =
    stats.completeCount + stats.checkInOnlyCount + stats.checkOutOnlyCount;

  const items = [
    {
      filter: 'all',
      label: 'Hadir',
      value: attendedCount,
      valueClass: 'text-zinc-950',
    },
    {
      filter: 'complete',
      label: 'Lengkap',
      value: stats.completeCount,
      valueClass: 'text-emerald-600',
    },
    {
      filter: 'check_in_only',
      label: 'Belum Pulang',
      value: stats.checkInOnlyCount,
      valueClass: 'text-amber-600',
    },
    {
      filter: 'absent',
      label: 'Belum Absen',
      value: stats.absentCount,
      valueClass: 'text-zinc-950',
    },
  ] as const;

  return (
    <div className="grid grid-cols-2 divide-y divide-zinc-200/80 overflow-hidden rounded-xl border border-zinc-200/90 bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0">
      {items.map((item) => {
        const isActive = activeFilter === item.filter;
        return (
          <button
            key={item.filter}
            type="button"
            onClick={() =>
              onSelectFilter(
                isActive && item.filter !== 'all' ? 'all' : item.filter
              )
            }
            className={`flex flex-col justify-between px-5 py-4 text-left transition-colors ${
              isActive ? 'bg-zinc-50' : 'bg-white hover:bg-zinc-50/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-500">
                {item.label}
              </span>
              <span className="text-[11px] font-medium text-zinc-400">
                Lihat →
              </span>
            </div>
            <p
              className={`mt-2.5 text-3xl font-bold tracking-tight tabular-nums ${item.valueClass}`}
            >
              {item.value}
            </p>
          </button>
        );
      })}
    </div>
  );
}
