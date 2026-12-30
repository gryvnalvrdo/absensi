'use client';

import { useState } from 'react';
import { BarChart3 } from 'lucide-react';
import type { MonthlyDailyTrendPoint } from '@/lib/attendance/monthlyRecap';
import { formatShortDateId } from '@/lib/date/timeHelper';

interface MonthlyTrendChartProps {
  dailyTrend: MonthlyDailyTrendPoint[];
  totalEmployees: number;
  monthLabel: string;
}

export function MonthlyTrendChart({
  dailyTrend,
  totalEmployees,
  monthLabel,
}: MonthlyTrendChartProps) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const hasAnyAttendance = dailyTrend.some((d) => d.totalPresent > 0);
  const defaultPoint =
    [...dailyTrend].reverse().find((d) => d.totalPresent > 0) ??
    dailyTrend[dailyTrend.length - 1] ??
    null;

  const activePoint =
    (selectedDate ? dailyTrend.find((d) => d.date === selectedDate) : null) ??
    defaultPoint;

  const maxY = Math.max(
    1,
    totalEmployees,
    ...dailyTrend.map((d) => d.totalPresent)
  );
  const midY = Math.round(maxY / 2);

  const workingPoints = dailyTrend.filter((d) => d.isWorkingDay);
  const avgSource = workingPoints.length > 0 ? workingPoints : dailyTrend;
  const avgPresent =
    avgSource.length > 0
      ? avgSource.reduce((sum, d) => sum + d.totalPresent, 0) / avgSource.length
      : 0;
  const avgPct = Math.min(100, Math.round((avgPresent / maxY) * 100));
  const avgDisplay = avgPresent.toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  // Penentuan label X-axis agar tanggal tidak bertabrakan (mis. 2930) di layar 375 px
  const shouldShowMobileLabel = (dayNumber: number, idx: number) => {
    if (dailyTrend.length <= 10) return true;
    if (idx === 0 || idx === dailyTrend.length - 1) return true;
    if (dayNumber % 5 === 0) {
      return dailyTrend.length - 1 - idx >= 2;
    }
    return false;
  };

  return (
    <section
      aria-label={`Tren Kehadiran Harian ${monthLabel}`}
      className="surface-card p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#5F6368]" />
            <h2 className="text-sm font-semibold text-[#232425]">
              Tren Kehadiran Harian ({monthLabel})
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[#5F6368]">
            Ketuk atau arahkan kursor ke titik tanggal untuk melihat rincian
            hadir tepat waktu dan terlambat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[#55595E]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#269E2E]" />
            Mayoritas Tepat Waktu
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#B05500]" />
            Ada Terlambat
          </span>
        </div>
      </div>

      {dailyTrend.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-[#D4D7DC] bg-[#FAFAFA] px-4 py-6 text-center text-xs text-[#5F6368]">
          Belum ada hari kerja berjalan pada bulan ini.
        </div>
      ) : !hasAnyAttendance ? (
        <div className="mt-4 rounded-xl border border-dashed border-[#D4D7DC] bg-[#FAFAFA] px-4 py-6 text-center text-xs text-[#5F6368]">
          Belum ada catatan kehadiran pada periode {monthLabel}.
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          {/* Kartu Sorotan Konteks Kiri */}
          {activePoint && (
            <div className="flex flex-col justify-between gap-3 rounded-2xl bg-[#FAFAFA] p-4 ring-1 ring-black/[0.06]">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-[#232425]">
                    {formatShortDateId(activePoint.date)}
                  </span>
                  {!activePoint.isWorkingDay && (
                    <span className="rounded-full bg-[#EDEDED] px-2 py-0.5 text-xs font-medium text-[#55595E]">
                      Hari Libur
                    </span>
                  )}
                </div>
                <div className="mt-2.5 flex items-baseline gap-1.5">
                  <span className="text-3xl font-medium tracking-tight tabular-nums text-[#232425]">
                    {activePoint.totalPresent}
                  </span>
                  {totalEmployees > 0 && (
                    <span className="text-sm text-[#5F6368] tabular-nums">
                      /{totalEmployees} hadir
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5 border-t border-zinc-200/70 pt-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-[#5F6368]">Tepat Waktu</span>
                  <strong className="font-semibold text-[#166B1D]">
                    {activePoint.onTimeCount}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5F6368]">Terlambat</span>
                  <strong className="font-semibold text-[#B05500]">
                    {activePoint.lateCount}
                  </strong>
                </div>
                {activePoint.checkOutOnlyCount > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[#5F6368]">Pulang Saja</span>
                    <strong className="font-semibold text-[#55595E]">
                      {activePoint.checkOutOnlyCount}
                    </strong>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Plot Lollipop + Garis Avg */}
          <div className="rounded-2xl bg-[#FAFAFA] p-3.5 ring-1 ring-black/[0.06]">
            {/* Avg Pill di luar plot agar tidak menabrak batang tinggi */}
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#232425] px-2.5 py-1 text-xs font-medium text-[#FAFAFA] tabular-nums">
                Rata-rata {avgDisplay} hadir / hari
              </span>
              <span className="text-xs text-[#5F6368]">
                Skala 0–{maxY} anggota
              </span>
            </div>

            <div className="flex items-stretch gap-2">
              {/* Y-Axis Scale */}
              <div
                aria-hidden="true"
                className="flex h-40 w-7 shrink-0 flex-col justify-between py-1 text-right text-xs font-medium tabular-nums text-[#5F6368]"
              >
                <span>{maxY}</span>
                <span>{midY}</span>
                <span>0</span>
              </div>

              {/* Stems + Avg Reference Line */}
              <div className="relative flex-1">
                {avgPresent > 0 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-[#5F6368]/65"
                    style={{ bottom: `calc(${avgPct}% + 22px)` }}
                  />
                )}

                <div
                  role="list"
                  aria-label="Grafik lollipop kehadiran per hari"
                  className="flex h-40 items-end gap-[2px] border-b border-[#D4D7DC] pb-1 sm:gap-1"
                >
                  {dailyTrend.map((point) => {
                    const isSelected = activePoint?.date === point.date;
                    const heightPct =
                      point.totalPresent > 0
                        ? Math.max(8, Math.round((point.totalPresent / maxY) * 100))
                        : 0;
                    const dotColor =
                      point.totalPresent === 0
                        ? '#D4D7DC'
                        : point.lateCount > 0
                          ? '#B05500'
                          : '#269E2E';

                    return (
                      <div
                        key={point.date}
                        role="listitem"
                        className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedDate(point.date)}
                          onMouseEnter={() => setSelectedDate(point.date)}
                          onFocus={() => setSelectedDate(point.date)}
                          aria-pressed={isSelected}
                          aria-label={`${formatShortDateId(point.date)}: ${point.totalPresent} hadir (${point.onTimeCount} tepat waktu, ${point.lateCount} terlambat)`}
                          className={`group flex h-full w-full flex-col items-center justify-end rounded-md py-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[#2A58EF]/40 ${
                            isSelected ? 'bg-[#ECF0FE]' : 'hover:bg-black/[0.04]'
                          }`}
                        >
                          {point.totalPresent > 0 ? (
                            <div
                              className="flex w-full flex-col items-center justify-start transition-all duration-200"
                              style={{ height: `${heightPct}%` }}
                            >
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white transition-transform duration-150 group-hover:scale-125 sm:h-3 sm:w-3"
                                style={{ backgroundColor: dotColor }}
                              />
                              <span
                                className={`w-[2px] flex-1 rounded-full ${
                                  isSelected ? 'bg-[#2A58EF]' : 'bg-[#D4D7DC]'
                                }`}
                              />
                            </div>
                          ) : (
                            <span className="h-1.5 w-1.5 rounded-full bg-[#D4D7DC]" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* X-axis tick numbers (tanpa tabrakan di 375 px) */}
                <div className="mt-1.5 flex items-center">
                  {dailyTrend.map((point, idx) => {
                    const isSelected = activePoint?.date === point.date;
                    const showOnMobile = shouldShowMobileLabel(
                      point.dayNumber,
                      idx
                    );
                    return (
                      <div
                        key={point.date}
                        className="flex min-w-0 flex-1 justify-center"
                      >
                        <span
                          className={`text-xs leading-none tabular-nums ${
                            isSelected
                              ? 'font-semibold text-[#2A58EF]'
                              : 'text-[#5F6368]'
                          } ${showOnMobile ? 'inline' : 'hidden sm:inline'}`}
                        >
                          {point.dayNumber}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
