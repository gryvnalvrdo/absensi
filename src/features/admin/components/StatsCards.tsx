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
      sublabel: 'Terdaftar aktif',
      value: stats.totalActiveEmployees,
      accentBar: 'bg-stone-900',
      dot: 'bg-stone-500',
    },
    {
      filter: 'complete',
      label: 'Lengkap',
      sublabel: 'Masuk & pulang',
      value: stats.completeCount,
      accentBar: 'bg-emerald-700',
      dot: 'bg-emerald-600',
    },
    {
      filter: 'check_in_only',
      label: 'Masuk Saja',
      sublabel: 'Belum pulang',
      value: stats.checkInOnlyCount,
      accentBar: 'bg-amber-600',
      dot: 'bg-amber-600',
    },
    {
      filter: 'check_out_only',
      label: 'Pulang Saja',
      sublabel: 'Tanpa masuk',
      value: stats.checkOutOnlyCount,
      accentBar: 'bg-orange-700',
      dot: 'bg-orange-600',
    },
    {
      filter: 'absent',
      label: 'Belum Absen',
      sublabel: 'Hari ini',
      value: stats.absentCount,
      accentBar: 'bg-stone-500',
      dot: 'bg-stone-400',
    },
  ];

  return (
    <div className="grid grid-cols-2 divide-y divide-[#E5E0D5] overflow-hidden rounded-2xl border border-[#E5E0D5] bg-white shadow-xs sm:grid-cols-5 sm:divide-x sm:divide-y-0">
      {items.map((item, idx) => {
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
            className={`group relative flex flex-col justify-between p-4 text-left transition-colors ${
              idx === 0 ? 'col-span-2 sm:col-span-1' : ''
            } ${
              isActive
                ? 'bg-[#FAF7F0]'
                : 'bg-white hover:bg-[#FCFBF8]'
            }`}
          >
            <span
              className={`absolute inset-x-0 top-0 h-[3px] transition-opacity ${item.accentBar} ${
                isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'
              }`}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-stone-700">
                {item.label}
              </span>
              <span className={`h-2 w-2 shrink-0 rounded-full ${item.dot}`} />
            </div>
            <div className="mt-3 flex items-baseline justify-between gap-2">
              <p className="text-3xl font-semibold tracking-tight tabular-nums text-stone-900">
                {item.value}
              </p>
              <span className="text-[11px] text-stone-500">{item.sublabel}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
