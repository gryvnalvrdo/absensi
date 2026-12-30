'use client';

import { LiveClock } from '@/components/shared/LiveClock';
import type { PublicSchedulePolicy } from '@/lib/attendance/policyConfig';

interface EmployeeHeroClockCardProps {
  serverNow: string | null;
  activeTimezone: string;
  schedulePolicy?: PublicSchedulePolicy | null;
  effectiveSchedule: {
    checkInOpen: boolean;
    checkOutOpen: boolean;
    checkOutLabel?: string;
  } | null;
  isPastLateCutoff: boolean;
}

export function EmployeeHeroClockCard({
  serverNow,
  activeTimezone,
  schedulePolicy,
  effectiveSchedule,
  isPastLateCutoff,
}: EmployeeHeroClockCardProps) {
  return (
    <section className="space-y-3.5 rounded-2xl border border-zinc-200/80 bg-white px-4 py-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <LiveClock
        serverNowIso={serverNow}
        timezone={activeTimezone}
        variant="hero"
      />

      {schedulePolicy && schedulePolicy.enforceSchedule && (
        <div className="flex flex-wrap items-center justify-center gap-2 border-t border-zinc-100 pt-3">
          {schedulePolicy.lockCheckInWindow ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                effectiveSchedule?.checkInOpen
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-600'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  effectiveSchedule?.checkInOpen
                    ? 'animate-pulse bg-emerald-500'
                    : 'bg-zinc-400'
                }`}
              />
              Masuk {schedulePolicy.checkInStartTime}–
              {schedulePolicy.checkInEndTime}
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                isPastLateCutoff
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isPastLateCutoff ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
              />
              {isPastLateCutoff
                ? `Lewat ${schedulePolicy.lateAfterTime} (Terlambat)`
                : `Tepat waktu ≤ ${schedulePolicy.lateAfterTime}`}
            </span>
          )}

          {schedulePolicy.lockCheckOutBeforeStart && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                effectiveSchedule?.checkOutOpen
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-600'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  effectiveSchedule?.checkOutOpen
                    ? 'animate-pulse bg-emerald-500'
                    : 'bg-zinc-400'
                }`}
              />
              {effectiveSchedule?.checkOutLabel === 'Sabtu fleksibel'
                ? 'Pulang fleksibel (Sabtu)'
                : `Pulang ≥ ${schedulePolicy.checkOutStartTime}`}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
