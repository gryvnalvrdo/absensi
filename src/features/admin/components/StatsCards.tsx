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
  const lateCount = stats.lateCount ?? 0;
  const attendancePct =
    stats.totalActiveEmployees > 0
      ? Math.round((attendedCount / stats.totalActiveEmployees) * 100)
      : 0;

  const items = [
    {
      filter: 'all',
      label: 'Hadir',
      value: attendedCount,
      sub: `dari ${stats.totalActiveEmployees}`,
      badge: `${attendancePct}%`,
      badgeClass: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80',
      dotClass: 'bg-emerald-500',
      valueClass: 'text-zinc-950',
    },
    {
      filter: 'late',
      label: 'Terlambat',
      value: lateCount,
      sub: 'lewat batas',
      badge: null,
      badgeClass: '',
      dotClass: lateCount > 0 ? 'bg-amber-500' : 'bg-zinc-300',
      valueClass: lateCount > 0 ? 'text-amber-600' : 'text-zinc-950',
    },
    {
      filter: 'check_in_only',
      label: 'Belum Pulang',
      value: stats.checkInOnlyCount,
      sub: 'sudah masuk',
      badge: null,
      badgeClass: '',
      dotClass: stats.checkInOnlyCount > 0 ? 'bg-sky-500' : 'bg-zinc-300',
      valueClass: stats.checkInOnlyCount > 0 ? 'text-sky-700' : 'text-zinc-950',
    },
    {
      filter: 'absent',
      label: 'Belum Absen',
      value: stats.absentCount,
      sub: 'belum tercatat',
      badge: null,
      badgeClass: '',
      dotClass: stats.absentCount > 0 ? 'bg-rose-500' : 'bg-zinc-300',
      valueClass: stats.absentCount > 0 ? 'text-rose-600' : 'text-zinc-950',
    },
  ] as const;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
            className={`group flex flex-col justify-between rounded-2xl border bg-white p-4 text-left shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all ${
              isActive
                ? 'border-zinc-900 ring-1 ring-zinc-900'
                : 'border-zinc-200/90 hover:border-zinc-300 hover:bg-zinc-50/40'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600">
                <span className={`h-1.5 w-1.5 rounded-full ${item.dotClass}`} />
                {item.label}
              </span>
              {item.badge ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${item.badgeClass}`}
                >
                  {item.badge}
                </span>
              ) : (
                <span
                  className={`text-[11px] font-medium transition-colors ${
                    isActive
                      ? 'text-zinc-900'
                      : 'text-zinc-400 group-hover:text-zinc-600'
                  }`}
                >
                  {isActive ? 'Aktif' : 'Filter'}
                </span>
              )}
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              <p
                className={`font-heading text-3xl font-bold tracking-tight tabular-nums ${item.valueClass}`}
              >
                {item.value}
              </p>
              <span className="text-xs text-zinc-400">{item.sub}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
