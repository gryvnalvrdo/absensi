'use client';

import { Download, History, Loader2, UserCheck } from 'lucide-react';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { DateInputId } from '@/components/ui/date-input-id';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TimeInput24h } from '@/components/ui/time-input-24h';
import {
  formatShortDateId,
  formatTimeId,
  getTimezoneShortLabel,
} from '@/lib/date/timeHelper';
import type { DailyAttendanceRow } from '@/types/attendance';

export interface AttendanceCorrectionLogItem {
  id: number;
  recordedAt: string;
  actorName: string;
  employeeName: string;
  attendanceDate: string;
  action: 'manual_checkin' | 'override_time' | 'reset_checkout';
  reason: string;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
}

function readSnapshotClock(
  state: Record<string, unknown> | null | undefined,
  key: 'check_in_at' | 'check_out_at',
  timezone: string
): string | null {
  if (!state) return null;
  const raw = state[key];
  if (typeof raw !== 'string' || !raw) return null;
  return formatTimeId(raw, timezone, false);
}

function describeCorrectionTimeChange(
  item: AttendanceCorrectionLogItem,
  timezone: string
): string | null {
  if (item.action === 'reset_checkout') {
    const prevOut = readSnapshotClock(item.beforeState, 'check_out_at', timezone);
    return prevOut ? `Jam pulang dihapus (${prevOut})` : null;
  }
  if (item.action === 'override_time') {
    const parts: string[] = [];
    const prevIn = readSnapshotClock(item.beforeState, 'check_in_at', timezone);
    const nextIn = readSnapshotClock(item.afterState, 'check_in_at', timezone);
    if (prevIn && nextIn && prevIn !== nextIn) {
      parts.push(`Masuk ${prevIn} → ${nextIn}`);
    }
    const prevOut = readSnapshotClock(item.beforeState, 'check_out_at', timezone);
    const nextOut = readSnapshotClock(item.afterState, 'check_out_at', timezone);
    if (prevOut !== nextOut && (prevOut || nextOut)) {
      parts.push(`Pulang ${prevOut ?? '-'} → ${nextOut ?? '-'}`);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }
  if (item.action === 'manual_checkin') {
    const nextIn = readSnapshotClock(item.afterState, 'check_in_at', timezone);
    return nextIn ? `Jam masuk dicatat: ${nextIn}` : null;
  }
  return null;
}

interface DailyDialogsProps {
  exportOpen: boolean;
  onExportOpenChange: (open: boolean) => void;
  exportFrom: string;
  onExportFromChange: (val: string) => void;
  exportTo: string;
  onExportToChange: (val: string) => void;
  onDownloadCsv: () => void;

  manualTarget: DailyAttendanceRow | null;
  manualTime: string;
  onManualTimeChange: (val: string) => void;
  manualNote: string;
  onManualNoteChange: (val: string) => void;
  manualSubmitting: boolean;
  fallbackTimezone: string;
  onCloseManual: () => void;
  onSubmitManualCheckIn: (e: React.FormEvent) => Promise<void>;

  correctionsOpen: boolean;
  onCorrectionsOpenChange: (open: boolean) => void;
  correctionsLoading: boolean;
  correctionsItems: AttendanceCorrectionLogItem[];
  activeDateLabel: string;
}

export function DailyDialogs({
  exportOpen,
  onExportOpenChange,
  exportFrom,
  onExportFromChange,
  exportTo,
  onExportToChange,
  onDownloadCsv,
  manualTarget,
  manualTime,
  onManualTimeChange,
  manualNote,
  onManualNoteChange,
  manualSubmitting,
  fallbackTimezone,
  onCloseManual,
  onSubmitManualCheckIn,
  correctionsOpen,
  onCorrectionsOpenChange,
  correctionsLoading,
  correctionsItems,
  activeDateLabel,
}: DailyDialogsProps) {
  return (
    <>
      <Dialog open={exportOpen} onOpenChange={onExportOpenChange}>
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-[#232425]">
              Unduh Laporan Absensi (CSV)
            </DialogTitle>
            <DialogDescription className="text-[#5F6368]">
              Pilih rentang tanggal (maksimal 93 hari) untuk diunduh sebagai berkas laporan.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="export-from">Dari</Label>
              <DateInputId
                id="export-from"
                value={exportFrom}
                onChange={onExportFromChange}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="export-to">Sampai</Label>
              <DateInputId
                id="export-to"
                value={exportTo}
                onChange={onExportToChange}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onExportOpenChange(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={onDownloadCsv}
              className="bg-primary text-white hover:bg-zinc-800"
            >
              <Download className="mr-1.5 h-4 w-4" />
              Unduh CSV
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(manualTarget)}
        onOpenChange={(open) => {
          if (!open && !manualSubmitting) onCloseManual();
        }}
      >
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <form onSubmit={(e) => void onSubmitManualCheckIn(e)}>
            <DialogHeader>
              <DialogTitle className="text-zinc-950">
                Absenkan Karyawan
              </DialogTitle>
              <DialogDescription className="text-zinc-500">
                Catat absen masuk tanpa foto untuk{' '}
                <strong className="text-zinc-900">
                  {manualTarget?.employee.full_name}
                </strong>{' '}
                (sudah melapor ke admin).
              </DialogDescription>
            </DialogHeader>
            <div className="my-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="manual-checkin-time" className="text-xs">
                  Jam Masuk
                </Label>
                <TimeInput24h
                  id="manual-checkin-time"
                  value={manualTime}
                  onChange={onManualTimeChange}
                  tzLabel={getTimezoneShortLabel(fallbackTimezone)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="manual-checkin-note" className="text-xs">
                  Alasan koreksi (wajib)
                </Label>
                <Input
                  id="manual-checkin-note"
                  type="text"
                  required
                  minLength={3}
                  maxLength={300}
                  value={manualNote}
                  onChange={(e) => onManualNoteChange(e.target.value)}
                  placeholder="Contoh: Sudah lapor WA ke HRD"
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={manualSubmitting}
                onClick={onCloseManual}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={manualSubmitting}
                className="bg-primary text-white hover:bg-zinc-800"
              >
                {manualSubmitting ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <UserCheck className="mr-1.5 h-4 w-4" />
                    Simpan Absen
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={correctionsOpen} onOpenChange={onCorrectionsOpenChange}>
        <DialogContent className="max-h-[85vh] overflow-y-auto border-zinc-200 bg-white sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-zinc-950">
              <History className="h-4 w-4 text-zinc-600" />
              Riwayat Koreksi Absensi
            </DialogTitle>
            <DialogDescription className="text-zinc-600">
              Catatan perubahan jam, absen manual, dan reset pulang untuk{' '}
              {activeDateLabel || 'tanggal terpilih'}.
            </DialogDescription>
          </DialogHeader>

          {correctionsLoading ? (
            <div className="py-8">
              <LoadingSpinner label="Memuat riwayat koreksi..." />
            </div>
          ) : correctionsItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/70 px-4 py-8 text-center text-xs text-zinc-600">
              Belum ada koreksi admin tercatat pada tanggal ini.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 rounded-xl border border-black/[0.08]">
              {correctionsItems.map((item) => {
                const timeChange = describeCorrectionTimeChange(
                  item,
                  fallbackTimezone
                );
                return (
                  <div key={item.id} className="space-y-1 px-3.5 py-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#232425]">
                        {item.employeeName}
                      </span>
                      <span className="rounded-full bg-[#EDEDED] px-2.5 py-0.5 text-xs font-medium text-[#55595E]">
                        {item.action === 'manual_checkin'
                          ? 'Absen Manual'
                          : item.action === 'override_time'
                            ? 'Ubah Jam'
                            : 'Reset Pulang'}
                      </span>
                    </div>
                    {timeChange && (
                      <p className="font-medium text-[#2A58EF] tabular-nums">
                        {timeChange}
                      </p>
                    )}
                    <p className="text-[#232425]">{item.reason}</p>
                    <p className="text-xs text-[#5F6368]">
                      Oleh {item.actorName} •{' '}
                      {formatShortDateId(item.recordedAt.slice(0, 10))}{' '}
                      {formatTimeId(item.recordedAt, fallbackTimezone)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onCorrectionsOpenChange(false)}
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
