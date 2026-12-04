'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ExternalLink,
  MapPin,
  Maximize2,
  Smartphone,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DailyCompletionBadge } from '@/components/shared/StatusBadge';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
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
}

function PhotoStage({ url, alt }: { url: string; alt: string }) {
  const [zoomed, setZoomed] = useState(false);

  return (
    <div className="space-y-2">
      <div className="relative flex justify-center overflow-hidden rounded-xl border border-stone-800 bg-[#141311] p-2">
        <button
          type="button"
          onClick={() => setZoomed((prev) => !prev)}
          className={`overflow-auto rounded-lg focus:outline-none ${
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
      <div className="flex items-center justify-between text-[11px] text-stone-500">
        <span>Klik foto untuk perbesar / perkecil</span>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium text-stone-800 hover:underline"
        >
          <Maximize2 className="h-3 w-3" />
          Buka Ukuran Penuh
        </a>
      </div>
    </div>
  );
}

export function PhotoPreviewModal({
  log,
  initialTab,
  checkInTimezone,
  checkOutTimezone,
  open,
  onOpenChange,
}: PhotoPreviewModalProps) {
  if (!log) return null;

  const completion = getDailyCompletionStatus(log);
  const checkOutOnly = isCheckOutOnlyLog(log);
  const defaultTab =
    initialTab === 'check_out' || checkOutOnly ? 'check_out' : 'check_in';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto border-[#E5E0D5] bg-[#FDFCFA] sm:max-w-xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle className="text-stone-900">
              {log.employee.full_name}
            </DialogTitle>
            <DailyCompletionBadge status={completion} />
          </div>
          <DialogDescription className="text-stone-600">
            {log.employee.position} • {formatShortDateId(log.attendance_date)} •
            Durasi Kerja:{' '}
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
          <TabsList className="grid w-full grid-cols-2 bg-[#ECE8DF]">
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
                <div className="flex items-center justify-between text-xs">
                  <span className="text-stone-500">
                    Jam Masuk:{' '}
                    <strong className="text-stone-900 tabular-nums">
                      {formatTimeId(log.check_in_at, checkInTimezone)}
                    </strong>
                  </span>
                </div>

                {log.check_in_photo_url ? (
                  <PhotoStage
                    url={log.check_in_photo_url}
                    alt={`Foto masuk ${log.employee.full_name}`}
                  />
                ) : (
                  <div className="rounded-xl border border-dashed border-[#DCD6CA] bg-[#FAF8F4] p-6 text-center text-xs text-stone-500">
                    Tidak ada foto masuk.
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[#EBE6DC] bg-[#FAF8F4] p-3.5 text-xs text-stone-600 sm:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-medium text-stone-400 uppercase">
                      Jam Masuk
                    </p>
                    <p className="mt-0.5 font-semibold text-stone-900 tabular-nums">
                      {formatTimeId(log.check_in_at, checkInTimezone)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-stone-400 uppercase">
                      ID Perangkat
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 font-medium text-stone-800">
                      <Smartphone className="h-3.5 w-3.5 text-stone-400" />
                      {formatDeviceShortLabel(log.check_in_device_hash)}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-[11px] font-medium text-stone-400 uppercase">
                      Kamera
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 font-medium text-stone-800">
                      <Camera className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                      <span>{log.check_in_camera_label ?? '-'}</span>
                    </p>
                  </div>
                  {(log.check_in_location_name ||
                    (log.check_in_latitude !== null &&
                      log.check_in_longitude !== null)) && (
                    <div className="border-t border-[#EBE6DC] pt-2.5 sm:col-span-2">
                      <p className="text-[11px] font-medium text-stone-400 uppercase">
                        Lokasi GPS Tercatat
                      </p>
                      {log.check_in_location_name && (
                        <p className="mt-0.5 flex items-start gap-1.5 font-medium text-stone-900">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                          <span>{log.check_in_location_name}</span>
                        </p>
                      )}
                      {log.check_in_latitude !== null &&
                        log.check_in_longitude !== null && (
                          <p className="mt-1 flex flex-wrap items-center gap-2 pl-5">
                            <span className="font-mono text-[11px] text-stone-700">
                              {log.check_in_dms ??
                                `${log.check_in_latitude.toFixed(6)}, ${log.check_in_longitude.toFixed(6)}`}
                              {log.check_in_gps_accuracy !== null
                                ? ` (±${Math.round(log.check_in_gps_accuracy)}m)`
                                : ''}
                            </span>
                            <a
                              href={`https://www.google.com/maps?q=${log.check_in_latitude},${log.check_in_longitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-stone-800 underline decoration-stone-300 underline-offset-2 hover:text-stone-950"
                            >
                              Buka di Google Maps
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </p>
                        )}
                    </div>
                  )}
                </div>
              </>
            )}
          </TabsContent>

          <TabsContent value="check_out" className="mt-3 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-stone-500">
                Jam Pulang:{' '}
                <strong className="text-stone-900 tabular-nums">
                  {log.check_out_at
                    ? formatTimeId(log.check_out_at, checkOutTimezone)
                    : '-'}
                </strong>
              </span>
            </div>

            {log.check_out_photo_url ? (
              <PhotoStage
                url={log.check_out_photo_url}
                alt={`Foto pulang ${log.employee.full_name}`}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-[#DCD6CA] bg-[#FAF8F4] p-6 text-center text-xs text-stone-500">
                Anggota belum melakukan absen pulang.
              </div>
            )}

            {log.check_out_at && (
              <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[#EBE6DC] bg-[#FAF8F4] p-3.5 text-xs text-stone-600 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-medium text-stone-400 uppercase">
                    Jam Pulang
                  </p>
                  <p className="mt-0.5 font-semibold text-stone-900 tabular-nums">
                    {formatTimeId(log.check_out_at, checkOutTimezone)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-stone-400 uppercase">
                    ID Perangkat
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 font-medium text-stone-800">
                    <Smartphone className="h-3.5 w-3.5 text-stone-400" />
                    {formatDeviceShortLabel(log.check_out_device_hash)}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-[11px] font-medium text-stone-400 uppercase">
                    Kamera
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 font-medium text-stone-800">
                    <Camera className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                    <span>{log.check_out_camera_label ?? '-'}</span>
                  </p>
                </div>
                {(log.check_out_location_name ||
                  (log.check_out_latitude !== null &&
                    log.check_out_longitude !== null)) && (
                  <div className="border-t border-[#EBE6DC] pt-2.5 sm:col-span-2">
                    <p className="text-[11px] font-medium text-stone-400 uppercase">
                      Lokasi GPS Tercatat
                    </p>
                    {log.check_out_location_name && (
                      <p className="mt-0.5 flex items-start gap-1.5 font-medium text-stone-900">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                        <span>{log.check_out_location_name}</span>
                      </p>
                    )}
                    {log.check_out_latitude !== null &&
                      log.check_out_longitude !== null && (
                        <p className="mt-1 flex flex-wrap items-center gap-2 pl-5">
                          <span className="font-mono text-[11px] text-stone-700">
                            {log.check_out_dms ??
                              `${log.check_out_latitude.toFixed(6)}, ${log.check_out_longitude.toFixed(6)}`}
                            {log.check_out_gps_accuracy !== null
                              ? ` (±${Math.round(log.check_out_gps_accuracy)}m)`
                              : ''}
                          </span>
                          <a
                            href={`https://www.google.com/maps?q=${log.check_out_latitude},${log.check_out_longitude}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-stone-800 underline decoration-stone-300 underline-offset-2 hover:text-stone-950"
                          >
                            Buka di Google Maps
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </p>
                      )}
                  </div>
                )}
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
      </DialogContent>
    </Dialog>
  );
}
