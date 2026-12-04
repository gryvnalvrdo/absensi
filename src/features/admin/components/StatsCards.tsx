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
    totalBase > 0
      ? Math.min(100, Math.round((attendedCount / totalBase) * 100))
      : 0;

  return (
    <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
      {/* KPI 1: Hadir Hari Ini (Ringkasan + Progress) */}
      <button
        type="button"
        onClick={() => onSelectFilter('all')}
        className={`group flex flex-col justify-between rounded-xl border bg-white p-4 text-left shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all ${
          activeFilter === 'all'
            ? 'border-zinc-900 ring-1 ring-zinc-900/15'
            : 'border-zinc-200/80 hover:border-zinc-300'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-500">
            Hadir Hari Ini
          </span>
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700">
            {attendedPct}%
          </span>
        </div>
        <div className="mt-3 flex items-baseline gap-1.5">
          <span className="text-2xl font-bold tracking-tight tabular-nums text-zinc-950 sm:text-3xl">
            {attendedCount}
          </span>
          <span className="text-xs font-medium text-zinc-400">
            / {totalBase} anggota
          </span>
        </div>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
          <div
            style={{ width: `${attendedPct}%` }}
            className="h-full rounded-full bg-emerald-600 transition-all duration-300"
          />
        </div>
      </button>

      {/* KPI 2: Lengkap */}
      <button
        type="button"
        onClick={() =>
          onSelectFilter(activeFilter === 'complete' ? 'all' : 'complete')
        }
        className={`flex flex-col justify-between rounded-xl border bg-white p-4 text-left shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all ${
          activeFilter === 'complete'
            ? 'border-emerald-600 ring-1 ring-emerald-600/20'
            : 'border-zinc-200/80 hover:border-zinc-300'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-500">Lengkap</span>
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
        </div>
        <div className="mt-3">
          <span className="text-2xl font-bold tracking-tight tabular-nums text-zinc-950 sm:text-3xl">
            {stats.completeCount}
          </span>
          <p className="mt-1 text-[11px] text-zinc-500">
            Sudah masuk &amp; pulang
          </p>
        </div>
      </button>

      {/* KPI 3: Belum Pulang */}
      <button
        type="button"
        onClick={() =>
          onSelectFilter(
            activeFilter === 'check_in_only' ? 'all' : 'check_in_only'
          )
        }
        className={`flex flex-col justify-between rounded-xl border bg-white p-4 text-left shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all ${
          activeFilter === 'check_in_only'
            ? 'border-amber-500 ring-1 ring-amber-500/20'
            : 'border-zinc-200/80 hover:border-zinc-300'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-500">
            Belum Pulang
          </span>
          <span className="h-2 w-2 rounded-full bg-amber-500" />
        </div>
        <div className="mt-3">
          <span className="text-2xl font-bold tracking-tight tabular-nums text-zinc-950 sm:text-3xl">
            {stats.checkInOnlyCount}
          </span>
          <p className="mt-1 text-[11px] text-zinc-500">Baru absen masuk</p>
        </div>
      </button>

      {/* KPI 4: Belum Absen */}
      <button
        type="button"
        onClick={() =>
          onSelectFilter(activeFilter === 'absent' ? 'all' : 'absent')
        }
        className={`flex flex-col justify-between rounded-xl border bg-white p-4 text-left shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all ${
          activeFilter === 'absent'
            ? 'border-zinc-800 ring-1 ring-zinc-800/20'
            : 'border-zinc-200/80 hover:border-zinc-300'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-500">Belum Absen</span>
          <span className="h-2 w-2 rounded-full bg-zinc-400" />
        </div>
        <div className="mt-3">
          <span className="text-2xl font-bold tracking-tight tabular-nums text-zinc-950 sm:text-3xl">
            {stats.absentCount}
          </span>
          <p className="mt-1 text-[11px] text-zinc-500">
            {stats.checkOutOnlyCount > 0
              ? `+ ${stats.checkOutOnlyCount} pulang tanpa masuk`
              : 'Belum ada catatan'}
          </p>
        </div>
      </button>
    </div>
  );
}
