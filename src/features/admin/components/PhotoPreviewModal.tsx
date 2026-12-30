'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Clock,
  ExternalLink,
  History,
  Loader2,
  RotateCcw,
  MapPin,
  Maximize2,
  Smartphone,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DailyCompletionBadge } from '@/components/shared/StatusBadge';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import { formatEmployeePositionLabel } from '@/lib/attendance/personName';
import {
  formatShortDateId,
  formatTimeId,
  formatWorkDurationId,
} from '@/lib/date/timeHelper';
import { formatDeviceShortLabel } from '@/lib/security/deviceToken';
import type { AttendanceLogWithEmployee } from '@/types/attendance';

interface PhotoPreviewModalProps {
  log: AttendanceLogWithEmployee | null;
  initialTab: 'check_in' | 'check_out';
  checkInTimezone: string;
  checkOutTimezone: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onResetCheckOut?: (logId: string, reason: string) => Promise<void>;
  onOverrideTime?: () => void;
}

function ResetCheckOutButton({
  logId,
  employeeName,
  onReset,
}: {
  logId: string;
  employeeName: string;
  onReset: (logId: string, reason: string) => Promise<void>;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [reason, setReason] = useState('');

  const handleConfirm = async () => {
    setResetting(true);
    try {
      await onReset(logId, reason.trim());
    } finally {
      setResetting(false);
      setConfirmOpen(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={resetting}
        className="h-7 border-red-200 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
        onClick={() => { setReason(''); setConfirmOpen(true); }}
      >
        {resetting ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
        Reset Pulang
      </Button>

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!resetting) setConfirmOpen(open);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="border-zinc-200 bg-white sm:max-w-sm"
        >
          <DialogHeader>
            <DialogTitle className="text-zinc-950">
              Reset absen pulang?
            </DialogTitle>
            <DialogDescription className="text-zinc-500">
              Catatan dan foto absen pulang {employeeName} akan dihapus agar
              anggota bisa absen pulang ulang.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="reset-checkout-reason" className="text-xs font-medium text-[#232425]">
              Alasan koreksi (wajib)
            </Label>
            <Input
              id="reset-checkout-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              disabled={resetting}
              placeholder="Contoh: Salah tekan absen pulang lebih awal"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={resetting}
              onClick={() => setConfirmOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={resetting || reason.trim().length < 3}
              onClick={() => void handleConfirm()}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {resetting ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="mr-1.5 h-4 w-4" />
              )}
              Reset Pulang
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function PhotoStage({ url, alt }: { url: string; alt: string }) {
  const [zoomed, setZoomed] = useState(false);

  return (
    <div className="space-y-2">
      <div className="relative flex justify-center overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 p-2">
        <button
          type="button"
          onClick={() => setZoomed((prev) => !prev)}
          className={`overflow-auto rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
            zoomed ? 'max-h-[68vh] w-full cursor-zoom-out' : 'cursor-zoom-in'
          }`}
          title={zoomed ? 'Klik untuk mengecilkan' : 'Klik untuk memperbesar'}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={alt}
            className={`transition-transform duration-200 ease-out ${
              zoomed
                ? 'mx-auto w-full max-w-none rounded-lg object-contain'
                : 'mx-auto max-h-[55vh] w-auto max-w-full rounded-lg object-contain hover:scale-[1.01]'
            }`}
          />
        </button>
      </div>
      <div className="flex justify-end text-xs text-zinc-500">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium text-zinc-800 hover:underline"
        >
          <Maximize2 className="h-3 w-3" />
          Buka Ukuran Penuh
        </a>
      </div>
    </div>
  );
}

interface CorrectionHistoryItem {
  id: number;
  recordedAt: string;
  actorName: string;
  action: 'manual_checkin' | 'override_time' | 'reset_checkout';
  reason: string;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
}

function readCorrectionClock(
  state: Record<string, unknown> | null | undefined,
  key: 'check_in_at' | 'check_out_at',
  timezone: string
): string | null {
  if (!state) return null;
  const raw = state[key];
  if (typeof raw !== 'string' || !raw) return null;
  return formatTimeId(raw, timezone, false);
}

function formatCorrectionDelta(
  item: CorrectionHistoryItem,
  timezone: string
): string | null {
  if (item.action === 'reset_checkout') {
    const prevOut = readCorrectionClock(item.beforeState, 'check_out_at', timezone);
    return prevOut ? `Jam pulang dihapus (${prevOut})` : null;
  }
  if (item.action === 'override_time') {
    const parts: string[] = [];
    const prevIn = readCorrectionClock(item.beforeState, 'check_in_at', timezone);
    const nextIn = readCorrectionClock(item.afterState, 'check_in_at', timezone);
    if (prevIn && nextIn && prevIn !== nextIn) {
      parts.push(`Masuk ${prevIn} → ${nextIn}`);
    }
    const prevOut = readCorrectionClock(item.beforeState, 'check_out_at', timezone);
    const nextOut = readCorrectionClock(item.afterState, 'check_out_at', timezone);
    if (prevOut !== nextOut && (prevOut || nextOut)) {
      parts.push(`Pulang ${prevOut ?? '-'} → ${nextOut ?? '-'}`);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }
  if (item.action === 'manual_checkin') {
    const nextIn = readCorrectionClock(item.afterState, 'check_in_at', timezone);
    return nextIn ? `Jam masuk dicatat: ${nextIn}` : null;
  }
  return null;
}

function correctionActionLabel(action: CorrectionHistoryItem['action']): string {
  switch (action) {
    case 'manual_checkin':
      return 'Absen Manual';
    case 'override_time':
      return 'Ubah Jam';
    case 'reset_checkout':
      return 'Reset Pulang';
  }
}

export function PhotoPreviewModal({
  log,
  initialTab,
  checkInTimezone,
  checkOutTimezone,
  open,
  onOpenChange,
  onResetCheckOut,
  onOverrideTime,
}: PhotoPreviewModalProps) {
  const [corrections, setCorrections] = useState<CorrectionHistoryItem[]>([]);
  const [loadingCorrections, setLoadingCorrections] = useState(false);

  const logId = log?.id ?? null;
  useEffect(() => {
    if (!open || !logId) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadingCorrections(true);
      void fetch(`/api/admin/logs/corrections?logId=${encodeURIComponent(logId)}`, {
        cache: 'no-store',
      })
        .then((res) => res.json())
        .then((json: { success?: boolean; data?: { items?: CorrectionHistoryItem[] } }) => {
          if (!cancelled && json?.success && json.data?.items) {
            setCorrections(json.data.items);
          }
        })
        .catch(() => {
          if (!cancelled) setCorrections([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingCorrections(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [logId, open]);

  if (!log) return null;

  const completion = getDailyCompletionStatus(log);
  const checkOutOnly = isCheckOutOnlyLog(log);
  const defaultTab =
    initialTab === 'check_out' || checkOutOnly ? 'check_out' : 'check_in';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto border-zinc-200 bg-white sm:max-w-xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="text-zinc-950">
                {log.employee.full_name}
              </DialogTitle>
              <DailyCompletionBadge status={completion} />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {!checkOutOnly && onOverrideTime && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOverrideTime}
                  className="min-h-8 border-zinc-200 px-2.5 text-xs text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
                >
                  <Clock className="mr-1 h-3 w-3" />
                  Ubah Jam
                </Button>
              )}
              {log.check_out_at && onResetCheckOut && (
                <ResetCheckOutButton
                  logId={log.id}
                  employeeName={log.employee.full_name}
                  onReset={onResetCheckOut}
                />
              )}
            </div>
          </div>
          <DialogDescription className="text-zinc-600">
            {formatEmployeePositionLabel(log.employee.position)} •{' '}
            {formatShortDateId(log.attendance_date)} • Durasi Kerja:{' '}
            {completion === 'complete'
              ? formatWorkDurationId(log.work_duration_minutes)
              : '-'}
          </DialogDescription>
        </DialogHeader>

        <Tabs
          key={`${log.id}-${defaultTab}`}
          defaultValue={defaultTab}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-2 bg-zinc-100">
            <TabsTrigger value="check_in">Foto Masuk</TabsTrigger>
            <TabsTrigger value="check_out">Foto Pulang</TabsTrigger>
          </TabsList>

          <TabsContent value="check_in" className="mt-3 space-y-3">
            {checkOutOnly ? (
              <div className="rounded-xl border border-dashed border-orange-200 bg-orange-50 p-6 text-center text-xs text-orange-900">
                Tidak ada absen masuk — anggota langsung melakukan absen pulang.
              </div>
            ) : (
              <>
                {log.check_in_photo_url ? (
                  <PhotoStage
                    url={log.check_in_photo_url}
                    alt={`Foto masuk ${log.employee.full_name}`}
                  />
                ) : log.status === 'manual_admin' ? (
                  <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50 p-5 text-center text-xs text-zinc-600">
                    <p className="font-semibold text-zinc-800">
                      Diabsenkan oleh Admin tanpa foto
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50 p-6 text-center text-xs text-zinc-500">
                    Tidak ada foto masuk.
                  </div>
                )}

                {log.admin_note && (
                  <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 px-3 py-2 text-xs text-zinc-700">
                    <span className="font-semibold text-zinc-900">Catatan Admin: </span>
                    <span>{log.admin_note}</span>
                  </div>
                )}

                <div className="space-y-3 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3.5 text-xs text-zinc-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-zinc-600">Jam Masuk</span>
                    <span className="font-semibold text-zinc-950 tabular-nums">
                      {formatTimeId(log.check_in_at, checkInTimezone)}
                    </span>
                  </div>
                  {(log.check_in_location_name ||
                    (log.check_in_latitude !== null &&
                      log.check_in_longitude !== null)) && (
                    <div className="border-t border-zinc-200/80 pt-2.5">
                      <p className="text-xs font-medium text-zinc-600 uppercase">
                        Lokasi GPS Tercatat
                      </p>
                      {log.check_in_location_name && (
                        <p className="mt-0.5 flex items-start gap-1.5 font-medium text-zinc-900">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <span>{log.check_in_location_name}</span>
                        </p>
                      )}
                      {log.check_in_latitude !== null &&
                        log.check_in_longitude !== null && (
                          <p className="mt-1.5 pl-5">
                            <a
                              href={`https://www.google.com/maps?q=${log.check_in_latitude},${log.check_in_longitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-8 items-center gap-1 font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-950"
                            >
                              Buka di Google Maps
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </p>
                        )}
                    </div>
                  )}
                  <details className="border-t border-zinc-200/80 pt-2.5">
                    <summary className="cursor-pointer font-medium text-zinc-600 hover:text-zinc-950 select-none">
                      Detail Teknis Perangkat &amp; Kamera
                    </summary>
                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <p className="text-xs font-medium text-zinc-600 uppercase">
                          ID Perangkat
                        </p>
                        <p className="mt-0.5 flex items-center gap-1.5 font-medium text-zinc-800">
                          <Smartphone className="h-3.5 w-3.5 text-zinc-600" />
                          {formatDeviceShortLabel(log.check_in_device_hash)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-zinc-600 uppercase">
                          Kamera
                        </p>
                        <p className="mt-0.5 flex items-center gap-1.5 font-medium text-zinc-800">
                          <Camera className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                          <span>{log.check_in_camera_label ?? '-'}</span>
                        </p>
                      </div>
                      {log.check_in_latitude !== null &&
                        log.check_in_longitude !== null && (
                          <div className="sm:col-span-2">
                            <p className="text-xs font-medium text-zinc-600 uppercase">
                              Koordinat &amp; Akurasi
                            </p>
                            <p className="mt-0.5 text-xs tabular-nums text-zinc-700">
                              {log.check_in_dms ??
                                `${log.check_in_latitude.toFixed(6)}, ${log.check_in_longitude.toFixed(6)}`}
                              {log.check_in_gps_accuracy !== null
                                ? ` (±${Math.round(log.check_in_gps_accuracy)}m)`
                                : ''}
                            </p>
                          </div>
                        )}
                    </div>
                  </details>
                </div>
              </>
            )}
          </TabsContent>

          <TabsContent value="check_out" className="mt-3 space-y-3">
            {log.check_out_photo_url ? (
              <PhotoStage
                url={log.check_out_photo_url}
                alt={`Foto pulang ${log.employee.full_name}`}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50 p-6 text-center text-xs text-zinc-500">
                Anggota belum melakukan absen pulang.
              </div>
            )}

            {log.check_out_at && (
              <div className="space-y-3 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3.5 text-xs text-zinc-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-zinc-600">Jam Pulang</span>
                  <span className="font-semibold text-zinc-950 tabular-nums">
                    {formatTimeId(log.check_out_at, checkOutTimezone)}
                  </span>
                </div>
                {(log.check_out_location_name ||
                  (log.check_out_latitude !== null &&
                    log.check_out_longitude !== null)) && (
                  <div className="border-t border-zinc-200/80 pt-2.5">
                    <p className="text-xs font-medium text-zinc-600 uppercase">
                      Lokasi GPS Tercatat
                    </p>
                    {log.check_out_location_name && (
                      <p className="mt-0.5 flex items-start gap-1.5 font-medium text-zinc-900">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>{log.check_out_location_name}</span>
                      </p>
                    )}
                    {log.check_out_latitude !== null &&
                      log.check_out_longitude !== null && (
                        <p className="mt-1.5 pl-5">
                          <a
                            href={`https://www.google.com/maps?q=${log.check_out_latitude},${log.check_out_longitude}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-8 items-center gap-1 font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-950"
                          >
                            Buka di Google Maps
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </p>
                      )}
                  </div>
                )}
                <details className="border-t border-zinc-200/80 pt-2.5">
                  <summary className="cursor-pointer font-medium text-zinc-600 hover:text-zinc-950 select-none">
                    Detail Teknis Perangkat &amp; Kamera
                  </summary>
                  <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <p className="text-xs font-medium text-zinc-600 uppercase">
                        ID Perangkat
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 font-medium text-zinc-800">
                        <Smartphone className="h-3.5 w-3.5 text-zinc-600" />
                        {formatDeviceShortLabel(log.check_out_device_hash)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-zinc-600 uppercase">
                        Kamera
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 font-medium text-zinc-800">
                        <Camera className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                        <span>{log.check_out_camera_label ?? '-'}</span>
                      </p>
                    </div>
                    {log.check_out_latitude !== null &&
                      log.check_out_longitude !== null && (
                        <div className="sm:col-span-2">
                          <p className="text-xs font-medium text-zinc-600 uppercase">
                            Koordinat &amp; Akurasi
                          </p>
                          <p className="mt-0.5 text-xs tabular-nums text-zinc-700">
                            {log.check_out_dms ??
                              `${log.check_out_latitude.toFixed(6)}, ${log.check_out_longitude.toFixed(6)}`}
                            {log.check_out_gps_accuracy !== null
                              ? ` (±${Math.round(log.check_out_gps_accuracy)}m)`
                              : ''}
                          </p>
                        </div>
                      )}
                  </div>
                </details>
              </div>
            )}
          </TabsContent>
        </Tabs>

        {log.anomaly_note && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Catatan Sistem</p>
              <p className="mt-0.5">{log.anomaly_note}</p>
            </div>
          </div>
        )}

        {(loadingCorrections || corrections.length > 0) && (
          <div className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-zinc-900">
              <History className="h-3.5 w-3.5 text-zinc-600" />
              <span>Riwayat Koreksi Admin ({corrections.length})</span>
            </div>
            {loadingCorrections ? (
              <p className="text-zinc-600">Memuat riwayat koreksi...</p>
            ) : (
              <div className="divide-y divide-zinc-200/70">
                {corrections.map((item) => {
                  const deltaText = formatCorrectionDelta(item, checkInTimezone);
                  return (
                    <div key={item.id} className="space-y-0.5 py-2 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#232425]">
                          <span className="rounded-full bg-[#EDEDED] px-2 py-0.5 text-xs font-medium text-[#55595E]">
                            {correctionActionLabel(item.action)}
                          </span>
                          {item.actorName}
                        </span>
                        <span className="tabular-nums text-[#5F6368]">
                          {formatShortDateId(item.recordedAt.slice(0, 10))}{' '}
                          {formatTimeId(item.recordedAt, checkInTimezone)}
                        </span>
                      </div>
                      {deltaText && (
                        <p className="font-medium text-[#2A58EF] tabular-nums">
                          {deltaText}
                        </p>
                      )}
                      <p className="text-[#232425]">{item.reason}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
