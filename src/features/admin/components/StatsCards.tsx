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
  const totalBase = Math.max(
    stats.totalActiveEmployees,
    stats.completeCount +
      stats.checkInOnlyCount +
      stats.checkOutOnlyCount +
      stats.absentCount
  );
  const attendedCount =
    stats.completeCount + stats.checkInOnlyCount + stats.checkOutOnlyCount;
  const attendedPct =
    totalBase > 0 ? Math.min(100, Math.round((attendedCount / totalBase) * 100)) : 0;

  const pctComplete = totalBase > 0 ? (stats.completeCount / totalBase) * 100 : 0;
  const pctInOnly = totalBase > 0 ? (stats.checkInOnlyCount / totalBase) * 100 : 0;
  const pctOutOnly = totalBase > 0 ? (stats.checkOutOnlyCount / totalBase) * 100 : 0;

  const items = [
    {
      filter: 'all',
      label: 'Total Anggota',
      sublabel: 'Terdaftar aktif',
      value: stats.totalActiveEmployees,
      accentBar: 'bg-stone-900',
      dot: 'bg-stone-700',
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
      dot: 'bg-amber-500',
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
    <div className="overflow-hidden rounded-2xl border border-[#E5E0D5] bg-white shadow-xs">
      <div className="space-y-2.5 border-b border-[#EBE6DC] bg-[#FCFBF8] px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-stone-600">
            Partisipasi Kehadiran Harian
          </span>
          <span className="font-semibold tabular-nums text-stone-900">
            {attendedCount} / {totalBase} anggota ({attendedPct}%)
          </span>
        </div>
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#ECE8DF]">
          {pctComplete > 0 && (
            <div
              style={{ width: `${pctComplete}%` }}
              className="h-full bg-emerald-700 transition-all duration-300"
              title={`Lengkap: ${stats.completeCount}`}
            />
          )}
          {pctInOnly > 0 && (
            <div
              style={{ width: `${pctInOnly}%` }}
              className="h-full bg-amber-500 transition-all duration-300"
              title={`Masuk Saja: ${stats.checkInOnlyCount}`}
            />
          )}
          {pctOutOnly > 0 && (
            <div
              style={{ width: `${pctOutOnly}%` }}
              className="h-full bg-orange-600 transition-all duration-300"
              title={`Pulang Saja: ${stats.checkOutOnlyCount}`}
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 divide-y divide-[#EBE6DC] sm:grid-cols-5 sm:divide-x sm:divide-y-0">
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
              } ${isActive ? 'bg-[#FAF6EE]' : 'bg-white hover:bg-[#FCFBF8]'}`}
            >
              <span
                className={`absolute inset-x-0 top-0 h-[3px] transition-opacity ${item.accentBar} ${
                  isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'
                }`}
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-wide text-stone-600 uppercase">
                  {item.label}
                </span>
                <span className={`h-2 w-2 shrink-0 rounded-full ${item.dot}`} />
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <p className="text-3xl font-semibold tracking-tight tabular-nums text-stone-900">
                  {item.value}
                </p>
                <span className="text-[11px] text-stone-500">
                  {item.sublabel}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
