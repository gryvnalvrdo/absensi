'use client';

import type { AdminDailyStats } from '@/types/attendance';

interface DailyAnalyticsStripProps {
  stats: AdminDailyStats;
}

export function DailyAnalyticsStrip({ stats }: DailyAnalyticsStripProps) {
  const totalEmployees = Math.max(
    stats.totalActiveEmployees,
    stats.completeCount +
      stats.checkInOnlyCount +
      stats.checkOutOnlyCount +
      stats.absentCount
  );
  const attendedCount =
    stats.completeCount + stats.checkInOnlyCount + stats.checkOutOnlyCount;
  const lateCount = stats.lateCount ?? 0;
  const onTimeCount = Math.max(
    0,
    attendedCount - lateCount - stats.checkOutOnlyCount
  );

  // Skor ketepatan waktu dihitung langsung dari data hadir aktual hari ini
  const punctualityScore =
    attendedCount > 0 ? Math.round((onTimeCount / attendedCount) * 100) : null;

  const totalTicks = 48;
  const toTicks = (count: number) =>
    totalEmployees > 0 ? Math.round((count / totalEmployees) * totalTicks) : 0;

  // Partisi strictly disjoint agar tidak ada double-counting antar status
  const completeTicks = toTicks(stats.completeCount);
  const inOnlyTicks = toTicks(stats.checkInOnlyCount);
  const outOnlyTicks = toTicks(stats.checkOutOnlyCount);

  const tickColors: string[] = [];
  for (let i = 0; i < totalTicks; i += 1) {
    if (i < completeTicks) {
      tickColors.push('#45B96B');
    } else if (i < completeTicks + inOnlyTicks) {
      tickColors.push('#6F8EF7');
    } else if (i < completeTicks + inOnlyTicks + outOnlyTicks) {
      tickColors.push('#F2A74B');
    } else {
      tickColors.push('#E5E7EB');
    }
  }

  const gaugeGradient =
    punctualityScore === null
      ? 'transparent'
      : punctualityScore >= 85
        ? 'repeating-linear-gradient(-45deg, #34B865, #34B865 9px, #42C773 9px, #42C773 18px)'
        : punctualityScore >= 60
          ? 'repeating-linear-gradient(-45deg, #F59E0B, #F59E0B 9px, #FAAD2B 9px, #FAAD2B 18px)'
          : 'repeating-linear-gradient(-45deg, #EF5A2B, #EF5A2B 9px, #F97316 9px, #F97316 18px)';

  const separatorColor =
    punctualityScore === null
      ? '#D4D7DC'
      : punctualityScore >= 85
        ? '#34B865'
        : punctualityScore >= 60
          ? '#F59E0B'
          : '#EF5A2B';

  const remainingPct = punctualityScore === null ? 100 : Math.max(0, 100 - punctualityScore);

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {/* Segmented Status Distribution */}
      <div className="surface-card flex flex-col justify-between gap-4 p-4 sm:p-5">
        <div className="space-y-1.5">
          <h2 className="text-sm font-medium text-[#18181B]">
            Distribusi Status Hari Ini
          </h2>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-[30px] leading-none font-medium tracking-[-0.03em] tabular-nums text-[#18181B]">
              {attendedCount}
            </span>
            <span className="text-xs font-medium text-[#6B7280] tabular-nums">
              /{totalEmployees} anggota hadir
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#55595E]">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="h-2 w-2 rounded-full bg-[#45B96B]" />
              Lengkap ({stats.completeCount})
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="h-2 w-2 rounded-full bg-[#6F8EF7]" />
              Sudah Masuk ({stats.checkInOnlyCount})
            </span>
            {stats.checkOutOnlyCount > 0 && (
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <span className="h-2 w-2 rounded-full bg-[#F2A74B]" />
                Pulang Saja ({stats.checkOutOnlyCount})
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="h-2 w-2 rounded-full bg-[#D1D5DB]" />
              Belum Absen ({stats.absentCount})
            </span>
          </div>

          <div
            aria-label="Diagram segmen status kehadiran hari ini"
            className="flex h-8 items-stretch gap-[3px]"
          >
            {tickColors.map((color, idx) => (
              <span
                key={idx}
                className="flex-1 rounded-full transition-colors duration-200"
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Punctuality Score Gauge (capsule + separator ala dashboard-kanan) */}
      <div className="surface-card flex flex-col justify-between gap-4 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1.5">
            <h2 className="text-sm font-medium text-[#18181B]">
              Skor Ketepatan Waktu
            </h2>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="text-[30px] leading-none font-medium tracking-[-0.03em] tabular-nums text-[#18181B]">
                {punctualityScore === null ? '-' : `${punctualityScore}%`}
              </span>
              <span className="text-xs text-[#6B7280] tabular-nums">
                {punctualityScore === null
                  ? 'Menunggu absen masuk pertama'
                  : `${onTimeCount} tepat waktu · ${lateCount} terlambat`}
              </span>
            </div>
          </div>

          {punctualityScore === null ? (
            <span className="shrink-0 rounded-full bg-[#F3F4F6] px-2.5 py-1 text-xs font-medium text-[#55595E]">
              Menunggu
            </span>
          ) : (
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ${
                punctualityScore >= 85
                  ? 'bg-[#DEF0E0] text-[#166B1D]'
                  : punctualityScore >= 60
                    ? 'bg-[#FDF7DD] text-[#B05500]'
                    : 'bg-[#FEF1EB] text-[#BF3500]'
              }`}
            >
              {punctualityScore >= 85
                ? 'Sangat Baik'
                : punctualityScore >= 60
                  ? 'Perlu Pantau'
                  : 'Banyak Terlambat'}
            </span>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex h-10 w-full items-center gap-1.5">
            {punctualityScore !== null && punctualityScore > 0 && (
              <div
                className="h-full rounded-[12px] transition-all duration-300"
                style={{
                  width: `${punctualityScore}%`,
                  background: gaugeGradient,
                }}
              />
            )}
            {punctualityScore !== null &&
              punctualityScore > 0 &&
              punctualityScore < 100 && (
                <span
                  aria-hidden="true"
                  className="h-8 w-[3px] shrink-0 rounded-full"
                  style={{ backgroundColor: separatorColor }}
                />
              )}
            {remainingPct > 0 && (
              <div className="h-full flex-1 rounded-[12px] bg-[#ECEEF0]" />
            )}
          </div>

          <div className="space-y-1">
            <div
              aria-hidden="true"
              className="flex items-center justify-between px-0.5"
            >
              {Array.from({ length: 21 }).map((_, idx) => (
                <span
                  key={idx}
                  className={
                    idx === 0 || idx === 10 || idx === 20
                      ? 'h-2 w-px bg-zinc-300'
                      : 'h-1.5 w-px bg-zinc-200'
                  }
                />
              ))}
            </div>
            <div className="flex justify-between text-xs font-medium tabular-nums text-[#6B7280]">
              <span>0</span>
              <span>50</span>
              <span>100</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
