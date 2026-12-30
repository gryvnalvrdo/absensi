'use client';

import { Button } from '@/components/ui/button';

interface EmployeeTodayStatusCardProps {
  employeeName: string;
  completionStatus: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  onOpenHistory: () => void;
}

export function EmployeeTodayStatusCard({
  employeeName,
  completionStatus,
  checkInTime,
  checkOutTime,
  onOpenHistory,
}: EmployeeTodayStatusCardProps) {
  return (
    <section className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-xs font-semibold text-zinc-900">
          Status Anda Hari Ini ({employeeName})
        </p>
        <p className="text-xs text-zinc-600">
          {completionStatus === 'complete'
            ? `Lengkap (${checkInTime ?? '-'} - ${checkOutTime ?? '-'})`
            : completionStatus === 'check_in_only'
              ? `Sudah masuk pukul ${checkInTime ?? '-'} (belum pulang)`
              : completionStatus === 'check_out_only'
                ? `Tercatat pulang pukul ${checkOutTime ?? '-'}`
                : 'Belum ada absen masuk hari ini'}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onOpenHistory}
        className="min-h-9 shrink-0 border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
      >
        Lihat Riwayat
      </Button>
    </section>
  );
}
