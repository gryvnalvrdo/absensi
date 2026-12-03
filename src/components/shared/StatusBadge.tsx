import type { DailyCompletionStatus } from '@/types/attendance';

export function DailyCompletionBadge({
  status,
}: {
  status: DailyCompletionStatus;
}) {
  switch (status) {
    case 'complete':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-900">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
          Lengkap
        </span>
      );
    case 'check_in_only':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-600" />
          Masuk Saja
        </span>
      );
    case 'check_out_only':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-medium text-orange-900">
          <span className="h-1.5 w-1.5 rounded-full bg-orange-600" />
          Pulang Saja
        </span>
      );
    case 'absent':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD7CA] bg-[#FAF8F4] px-2.5 py-0.5 text-xs font-medium text-stone-600">
          <span className="h-1.5 w-1.5 rounded-full bg-stone-400" />
          Belum Absen
        </span>
      );
  }
}
