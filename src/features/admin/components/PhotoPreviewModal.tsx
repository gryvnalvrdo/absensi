'use client';

import {
  AlertTriangle,
  Camera,
  ExternalLink,
  MapPin,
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
import {
  CheckInStatusBadge,
  DailyCompletionBadge,
} from '@/components/shared/StatusBadge';
import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import {
  formatShortDateId,
  formatTimeId,
  formatWorkDurationId,
} from '@/lib/date/timeHelper';
import { inferIndonesianTimezoneFromCoords } from '@/lib/date/timezoneHelper';
import type { AttendanceLogWithEmployee } from '@/types/attendance';

interface PhotoPreviewModalProps {
  log: AttendanceLogWithEmployee | null;
  timezone: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PhotoPreviewModal({
  log,
  timezone,
  open,
  onOpenChange,
}: PhotoPreviewModalProps) {
  if (!log) return null;

  const completion = getDailyCompletionStatus(log);
  const checkOutOnly = isCheckOutOnlyLog(log);
  const checkInLocalTz = inferIndonesianTimezoneFromCoords(
    log.check_in_latitude,
    log.check_in_longitude
  );
  const checkOutLocalTz = inferIndonesianTimezoneFromCoords(
    log.check_out_latitude,
    log.check_out_longitude
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle>{log.employee.full_name}</DialogTitle>
            <DailyCompletionBadge status={completion} />
          </div>
          <DialogDescription>
            {log.employee.position} • {formatShortDateId(log.attendance_date)} •
            Durasi Kerja:{' '}
            {completion === 'complete'
              ? formatWorkDurationId(log.work_duration_minutes)
              : '-'}
          </DialogDescription>
        </DialogHeader>

        {log.anomaly_note && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">Catatan Sistem</p>
              <p className="mt-0.5">{log.anomaly_note}</p>
            </div>
          </div>
        )}

        {log.admin_note && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <span className="font-semibold">Catatan Admin:</span>{' '}
            {log.admin_note}
          </div>
        )}

        <Tabs
          key={log.id}
          defaultValue={checkOutOnly ? 'check_out' : 'check_in'}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="check_in">Foto Masuk</TabsTrigger>
            <TabsTrigger value="check_out">Foto Pulang</TabsTrigger>
          </TabsList>

          <TabsContent value="check_in" className="mt-3 space-y-3">
            {checkOutOnly ? (
              <div className="rounded-xl border border-dashed border-rose-200 bg-rose-50/70 p-6 text-center text-xs text-rose-800">
                Tidak ada absen masuk — anggota langsung melakukan absen pulang.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <span className="text-slate-500">
                      Jam Masuk:{' '}
                      <strong className="text-slate-900">
                        {formatTimeId(log.check_in_at, timezone)}
                      </strong>
                    </span>
                    {checkInLocalTz && checkInLocalTz !== timezone && (
                      <p className="text-[11px] text-slate-500">
                        Waktu lokal GPS:{' '}
                        {formatTimeId(log.check_in_at, checkInLocalTz)}
                      </p>
                    )}
                  </div>
                  {(log.status === 'excused' || log.status === 'sick') && (
                    <CheckInStatusBadge status={log.status} />
                  )}
                </div>

                {log.check_in_photo_url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={log.check_in_photo_url}
                    alt={`Foto masuk ${log.employee.full_name}`}
                    className="mx-auto aspect-[3/4] w-full max-w-[300px] rounded-xl border border-slate-200 object-cover"
                  />
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
                    Tidak ada foto masuk (dicatat manual/izin/sakit oleh Admin).
                  </div>
                )}

                <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                  {log.check_in_location_name && (
                    <p className="flex items-start gap-1.5 font-medium text-slate-900">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>{log.check_in_location_name}</span>
                    </p>
                  )}
                  {log.check_in_latitude !== null &&
                    log.check_in_longitude !== null && (
                      <p className="flex flex-wrap items-center gap-2 pl-5">
                        <span className="font-mono text-[11px] text-slate-700">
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
                          className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                        >
                          Buka di Google Maps
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </p>
                    )}
                  <p className="flex items-center gap-1.5">
                    <Camera className="h-3.5 w-3.5 text-slate-400" />
                    Kamera: {log.check_in_camera_label ?? '-'}
                  </p>
                  <p className="flex items-center gap-1.5">
                    <Smartphone className="h-3.5 w-3.5 text-slate-400" />
                    ID Perangkat:{' '}
                    {log.check_in_device_hash
                      ? log.check_in_device_hash.slice(0, 12)
                      : '-'}
                  </p>
                </div>
              </>
            )}
          </TabsContent>

          <TabsContent value="check_out" className="mt-3 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <div>
                <span className="text-slate-500">
                  Jam Pulang:{' '}
                  <strong className="text-slate-900">
                  {log.check_out_at
                    ? formatTimeId(log.check_out_at, timezone)
                    : '-'}
                </strong>
              </span>
              {log.check_out_at &&
                checkOutLocalTz &&
                checkOutLocalTz !== timezone && (
                  <p className="text-[11px] text-slate-500">
                    Waktu lokal GPS:{' '}
                    {formatTimeId(log.check_out_at, checkOutLocalTz)}
                  </p>
                )}
            </div>
          </div>

            {log.check_out_photo_url ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={log.check_out_photo_url}
                alt={`Foto pulang ${log.employee.full_name}`}
                className="mx-auto aspect-[3/4] w-full max-w-[300px] rounded-xl border border-slate-200 object-cover"
              />
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
                {log.check_out_at
                  ? 'Tidak ada foto pulang (dicatat manual oleh Admin).'
                  : 'Anggota belum melakukan absen pulang.'}
              </div>
            )}

            {log.check_out_at && (
              <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                {log.check_out_location_name && (
                  <p className="flex items-start gap-1.5 font-medium text-slate-900">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>{log.check_out_location_name}</span>
                  </p>
                )}
                {log.check_out_latitude !== null &&
                  log.check_out_longitude !== null && (
                    <p className="flex flex-wrap items-center gap-2 pl-5">
                      <span className="font-mono text-[11px] text-slate-700">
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
                        className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                      >
                        Buka di Google Maps
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </p>
                  )}
                <p className="flex items-center gap-1.5">
                  <Camera className="h-3.5 w-3.5 text-slate-400" />
                  Kamera: {log.check_out_camera_label ?? '-'}
                </p>
                <p className="flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 text-slate-400" />
                  ID Perangkat:{' '}
                  {log.check_out_device_hash
                    ? log.check_out_device_hash.slice(0, 12)
                    : '-'}
                </p>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
