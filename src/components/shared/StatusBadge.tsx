import { CheckCircle2, Clock, LogIn, LogOut, UserCheck } from 'lucide-react';
import type { DailyCompletionStatus } from '@/types/attendance';

export function DailyCompletionBadge({
  status,
}: {
  status: DailyCompletionStatus;
}) {
  switch (status) {
    case 'complete':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DEF0E0] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[#166B1D]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#269E2E]" />
          Lengkap
        </span>
      );
    case 'check_in_only':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECF0FE] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[#1D4ED8]">
          <LogIn className="h-3.5 w-3.5 shrink-0 text-[#2A58EF]" />
          Sudah Masuk
        </span>
      );
    case 'check_out_only':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF1EB] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[#BF3500]">
          <LogOut className="h-3.5 w-3.5 shrink-0 text-[#EA4604]" />
          Pulang Saja
        </span>
      );
    case 'absent':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EDEDED] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[#55595E]">
          <Clock className="h-3.5 w-3.5 shrink-0 text-[#5F6368]" />
          Belum Absen
        </span>
      );
  }
}

export function LatenessBadge({ lateMinutes }: { lateMinutes?: number | null }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF7DD] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[#B05500]">
      <Clock className="h-3 w-3 shrink-0 text-[#B05500]" />
      Terlambat {lateMinutes == null ? '(menit tidak diketahui)' : `+${lateMinutes} mnt`}
    </span>
  );
}

export function ManualAdminBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#EDEDED] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-[#55595E]">
      <UserCheck className="h-3 w-3 shrink-0 text-[#55595E]" />
      Absen Admin
    </span>
  );
}
