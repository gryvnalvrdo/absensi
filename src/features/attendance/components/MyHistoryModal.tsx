'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  MapPin,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatWorkDurationId } from '@/lib/date/timeHelper';
import type { ApiResponse, DailyCompletionStatus } from '@/types/attendance';

interface MyHistoryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employeeName: string;
}

interface HistoryLogItem {
  id: string;
  attendanceDate: string;
  dateLabel: string;
  completionStatus: DailyCompletionStatus;
  checkInTime: string | null;
  checkOutTime: string | null;
  isLate: boolean;
  lateMinutes: number | null;
  isManualAdmin: boolean;
  workDurationMinutes: number | null;
  officeName: string | null;
}

interface MyHistoryPayload {
  month: string;
  currentMonth: string;
  oldestAllowedMonth: string;
  monthLabel: string;
  summary: {
    presentDays: number;
    completeDays: number;
    onTimeDays: number;
    lateDays: number;
    totalLateMinutes: number | null;
    totalWorkMinutes: number;
  };
  logs: HistoryLogItem[];
}

function shiftMonth(monthStr: string, delta: number): string {
  const [yStr, mStr] = monthStr.split('-');
  const y = Number.parseInt(yStr ?? '', 10);
  const m = Number.parseInt(mStr ?? '', 10);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthStr;
  const dt = new Date(Date.UTC(y, m - 1 + delta, 15));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function MyHistoryModal({
  open,
  onOpenChange,
  employeeName,
}: MyHistoryModalProps) {
  const [month, setMonth] = useState('');
  const [data, setData] = useState<MyHistoryPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSession, setNeedsSession] = useState(false);

  const loadHistory = useCallback(
    async (targetMonth: string) => {
      setLoading(true);
      setError(null);
      setNeedsSession(false);
      try {
        const params = new URLSearchParams();
        if (targetMonth) params.set('month', targetMonth);
        const res = await fetch(
          `/api/attendance/my-history?${params.toString()}`,
          { cache: 'no-store' }
        );
        const json = (await res.json()) as ApiResponse<MyHistoryPayload>;
        if (!res.ok || !json.success || !json.data) {
          if (res.status === 401 || res.status === 403) {
            setNeedsSession(true);
            return;
          }
          setError(json.error ?? 'Gagal memuat riwayat absensi.');
          return;
        }
        setData(json.data);
        if (!targetMonth) {
          setMonth(json.data.month);
        }
      } catch {
        setError('Gagal terhubung ke server.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      void loadHistory(month);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadHistory, month, open]);

  const activeMonth = month || data?.month || '';
  const canGoPrev = Boolean(
    data && activeMonth > data.oldestAllowedMonth && !loading
  );
  const canGoNext = Boolean(data && activeMonth < data.currentMonth && !loading);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto border-zinc-200 bg-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-zinc-950">
            <CalendarDays className="h-4 w-4 text-zinc-500" />
            Riwayat Absen Saya
          </DialogTitle>
          <DialogDescription className="text-zinc-600">
            Catatan kehadiran pribadi untuk{' '}
            <strong className="text-zinc-900">{employeeName}</strong>.
          </DialogDescription>
        </DialogHeader>

        {!needsSession && (
          <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={!canGoPrev}
              onClick={() => setMonth(shiftMonth(activeMonth, -1))}
              aria-label="Bulan sebelumnya"
              className="h-9 w-9"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-xs font-semibold text-zinc-900">
              {data?.monthLabel ?? 'Memuat bulan...'}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={!canGoNext}
              onClick={() => setMonth(shiftMonth(activeMonth, 1))}
              aria-label="Bulan berikutnya"
              className="h-9 w-9"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}

        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-600">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuat riwayat absensi...
          </div>
        ) : needsSession ? (
          <div className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50 p-4 text-center">
            <p className="text-sm font-semibold text-zinc-900">
              Belum ada riwayat di perangkat ini
            </p>
            <p className="text-xs leading-relaxed text-zinc-600">
              Lakukan 1x absen masuk atau pulang di browser ini terlebih
              dahulu agar catatan kehadiran pribadi Anda tersimpan di perangkat
              ini.
            </p>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
            {error}
          </div>
        ) : data ? (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 text-center">
                <p className="text-xs font-medium text-zinc-600">Hadir</p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-zinc-950">
                  {data.summary.presentDays}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 text-center">
                <p className="text-xs font-medium text-zinc-600">
                  Terlambat
                </p>
                <p
                  className={`mt-0.5 text-lg font-bold tabular-nums ${
                    data.summary.lateDays > 0
                      ? 'text-amber-700'
                      : 'text-zinc-950'
                  }`}
                >
                  {data.summary.lateDays}x
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 text-center">
                <p className="text-xs font-medium text-zinc-600">
                  Total Jam
                </p>
                <p className="mt-1 text-xs font-bold tabular-nums text-zinc-950">
                  {data.summary.totalWorkMinutes > 0
                    ? formatWorkDurationId(data.summary.totalWorkMinutes)
                    : '0 mnt'}
                </p>
              </div>
            </div>

            {data.logs.length === 0 ? (
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/50 py-8 text-center text-xs text-zinc-600">
                Belum ada catatan absensi pada bulan ini.
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200/80">
                {data.logs.map((item) => (
                  <div key={item.id} className="space-y-1 px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900">
                        {item.dateLabel}
                      </span>
                      <div className="flex items-center gap-1">
                        {item.isLate && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                            Terlambat
                            {item.lateMinutes === null
                              ? ' (menit tidak diketahui)' : ` +${item.lateMinutes}m`}
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            item.completionStatus === 'complete'
                              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                              : item.completionStatus === 'check_in_only'
                                ? 'bg-sky-50 text-sky-800 ring-1 ring-sky-200'
                                : 'bg-orange-50 text-orange-800 ring-1 ring-orange-200'
                          }`}
                        >
                          {item.completionStatus === 'complete'
                            ? 'Lengkap'
                            : item.completionStatus === 'check_in_only'
                              ? 'Belum Pulang'
                              : 'Pulang Saja'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
                      <span className="font-medium tabular-nums text-zinc-800">
                        {item.checkInTime ?? '-'} → {item.checkOutTime ?? '-'}
                      </span>
                      {item.workDurationMinutes !== null && (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Clock className="h-3 w-3" />
                          {formatWorkDurationId(item.workDurationMinutes)}
                        </span>
                      )}
                    </div>

                    {item.officeName && (
                      <p className="inline-flex items-center gap-1 text-xs text-zinc-600">
                        <MapPin className="h-3 w-3 text-zinc-500" />
                        {item.officeName}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
