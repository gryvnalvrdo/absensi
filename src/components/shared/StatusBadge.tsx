import type { DailyCompletionStatus } from '@/types/attendance';

export function DailyCompletionBadge({
  status,
}: {
  status: DailyCompletionStatus;
}) {
  switch (status) {
    case 'complete':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
          Lengkap
        </span>
      );
    case 'check_in_only':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800">
          <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
          Sudah Masuk
        </span>
      );
    case 'check_out_only':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-medium text-orange-800">
          <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
          Pulang Saja
        </span>
      );
    case 'absent':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-xs font-medium text-zinc-600">
          <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
          Belum Absen
        </span>
      );
  }
}

export function LatenessBadge({ lateMinutes }: { lateMinutes?: number | null }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
      Terlambat {lateMinutes == null ? '(menit tidak diketahui)' : `+${lateMinutes}m`}
    </span>
  );
}

export function ManualAdminBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700">
      Absen Admin
    </span>
  );
}
