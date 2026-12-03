'use client';

import {
  AlertTriangle,
  ExternalLink,
  Eye,
  LogIn,
  LogOut,
  MapPin,
  Plus,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  CheckInStatusBadge,
  DailyCompletionBadge,
} from '@/components/shared/StatusBadge';
import { formatTimeId, formatWorkDurationId } from '@/lib/date/timeHelper';
import type {
  AttendanceLogWithEmployee,
  DailyAttendanceRow,
} from '@/types/attendance';

interface AttendanceTableProps {
  rows: DailyAttendanceRow[];
  timezone: string;
  onPreviewPhoto: (log: AttendanceLogWithEmployee) => void;
  onManualCheckOut: (employeeId: string) => void;
  onManualCheckIn: (employeeId: string) => void;
}

function LocationCell({
  label,
  locationName,
  dms,
  lat,
  lng,
}: {
  label?: string;
  locationName: string | null;
  dms: string | null;
  lat: number | null;
  lng: number | null;
}) {
  if (lat === null || lng === null) {
    return null;
  }

  return (
    <div className="max-w-[230px] space-y-0.5 text-xs">
      {label && <span className="font-semibold text-slate-500">{label}: </span>}
      <p
        className="truncate font-medium text-slate-800"
        title={locationName ?? dms ?? ''}
      >
        {locationName ?? dms}
      </p>
      {dms && <p className="font-mono text-[10px] text-slate-500">{dms}</p>}
      <a
        href={`https://www.google.com/maps?q=${lat},${lng}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
      >
        Buka Peta
        <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );
}

export function AttendanceTable({
  rows,
  timezone,
  onPreviewPhoto,
  onManualCheckOut,
  onManualCheckIn,
}: AttendanceTableProps) {
  return (
    <div className="space-y-4">
      {/* Tampilan Kartu Mobile (1 kartu per anggota per hari) */}
      <div className="space-y-3 md:hidden">
        {rows.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            Tidak ada data anggota untuk filter ini.
          </div>
        ) : (
          rows.map((row) => {
            const { employee, completion_status: status, log } = row;
            const isExcusedOrSick = status === 'excused' || status === 'sick';
            const showLocalInZone =
              row.check_in_timezone && row.check_in_timezone !== timezone;
            const showLocalOutZone =
              row.check_out_timezone && row.check_out_timezone !== timezone;

            return (
              <div
                key={employee.id}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {employee.full_name}
                    </p>
                    <p className="text-xs text-slate-500">{employee.position}</p>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <DailyCompletionBadge status={status} />
                    {log?.anomaly_note && (
                      <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100 border-rose-200">
                        <AlertTriangle className="mr-1 h-3 w-3" />
                        Anomali
                      </Badge>
                    )}
                  </div>
                </div>

                {log && (
                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 text-xs">
                    <div>
                      <p className="text-slate-500">Masuk</p>
                      {status === 'check_out_only' ? (
                        <p className="mt-1 font-medium text-rose-700">
                          Tidak Absen Masuk
                        </p>
                      ) : isExcusedOrSick ? (
                        <div className="mt-1">
                          <CheckInStatusBadge status={log.status} />
                        </div>
                      ) : (
                        <>
                          <p className="mt-0.5 font-semibold tabular-nums text-slate-900">
                            {formatTimeId(log.check_in_at, timezone)}
                          </p>
                          {showLocalInZone && (
                            <p className="text-[10px] text-slate-500">
                              Lokal:{' '}
                              {formatTimeId(
                                log.check_in_at,
                                row.check_in_timezone!
                              )}
                            </p>
                          )}
                        </>
                      )}
                    </div>

                    <div>
                      <p className="text-slate-500">Pulang</p>
                      {isExcusedOrSick ? (
                        <p className="mt-1 text-slate-400">-</p>
                      ) : log.check_out_at ? (
                        <>
                          <p className="mt-0.5 font-semibold tabular-nums text-slate-900">
                            {formatTimeId(log.check_out_at, timezone)}
                          </p>
                          {showLocalOutZone && (
                            <p className="text-[10px] text-slate-500">
                              Lokal:{' '}
                              {formatTimeId(
                                log.check_out_at,
                                row.check_out_timezone!
                              )}
                            </p>
                          )}
                        </>
                      ) : (
                        <p className="mt-0.5 text-slate-400">Belum Pulang</p>
                      )}
                    </div>
                  </div>
                )}

                {log &&
                  ((log.check_in_latitude !== null &&
                    log.check_in_longitude !== null) ||
                    (log.check_out_latitude !== null &&
                      log.check_out_longitude !== null)) && (
                    <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs">
                      {log.check_in_latitude !== null &&
                        log.check_in_longitude !== null && (
                          <div>
                            <p className="flex items-center gap-1 font-medium text-slate-700">
                              <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                              Masuk:{' '}
                              {log.check_in_location_name ?? log.check_in_dms}
                            </p>
                            {log.check_in_dms && (
                              <p className="pl-4 font-mono text-[10px] text-slate-500">
                                {log.check_in_dms}
                              </p>
                            )}
                          </div>
                        )}
                      {log.check_out_latitude !== null &&
                        log.check_out_longitude !== null && (
                          <div>
                            <p className="flex items-center gap-1 font-medium text-slate-700">
                              <MapPin className="h-3.5 w-3.5 text-blue-600" />
                              Pulang:{' '}
                              {log.check_out_location_name ?? log.check_out_dms}
                            </p>
                            {log.check_out_dms && (
                              <p className="pl-4 font-mono text-[10px] text-slate-500">
                                {log.check_out_dms}
                              </p>
                            )}
                          </div>
                        )}
                    </div>
                  )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    Durasi:{' '}
                    <strong className="text-slate-800">
                      {log && status === 'complete'
                        ? formatWorkDurationId(log.work_duration_minutes)
                        : '-'}
                    </strong>
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {status === 'absent' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onManualCheckIn(employee.id)}
                      >
                        <Plus className="mr-1 h-3.5 w-3.5" />
                        Catat Manual
                      </Button>
                    )}
                    {status === 'check_in_only' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onManualCheckOut(employee.id)}
                      >
                        <LogOut className="mr-1 h-3.5 w-3.5" />
                        Catat Pulang
                      </Button>
                    )}
                    {status === 'check_out_only' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onManualCheckIn(employee.id)}
                      >
                        <LogIn className="mr-1 h-3.5 w-3.5" />
                        Catat Masuk
                      </Button>
                    )}
                    {log && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onPreviewPhoto(log)}
                      >
                        <Eye className="mr-1 h-3.5 w-3.5" />
                        Lihat Foto
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Tampilan Tabel Desktop Tunggal (1 baris per anggota per hari) */}
      <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs md:block">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50/80">
              <TableHead>Nama &amp; Jabatan</TableHead>
              <TableHead>Status Harian</TableHead>
              <TableHead>Absen Masuk</TableHead>
              <TableHead>Absen Pulang</TableHead>
              <TableHead>Durasi Kerja</TableHead>
              <TableHead>Lokasi Terdeteksi (Derajat)</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-8 text-center text-sm text-slate-500"
                >
                  Tidak ada data anggota untuk filter ini.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => {
                const { employee, completion_status: status, log } = row;
                const isExcusedOrSick =
                  status === 'excused' || status === 'sick';
                const showLocalInZone =
                  row.check_in_timezone && row.check_in_timezone !== timezone;
                const showLocalOutZone =
                  row.check_out_timezone && row.check_out_timezone !== timezone;

                return (
                  <TableRow
                    key={employee.id}
                    className={status === 'absent' ? 'bg-slate-50/40' : ''}
                  >
                    <TableCell>
                      <p className="font-semibold text-slate-900">
                        {employee.full_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {employee.position}
                      </p>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <DailyCompletionBadge status={status} />
                        {log?.anomaly_note && (
                          <span
                            title={log.anomaly_note}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700"
                          >
                            <AlertTriangle className="h-3 w-3" />
                            Ada Catatan
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell>
                      {!log ? (
                        <span className="text-xs text-slate-400">-</span>
                      ) : status === 'check_out_only' ? (
                        <span className="text-xs font-medium text-rose-700">
                          Tidak Absen Masuk
                        </span>
                      ) : isExcusedOrSick ? (
                        <CheckInStatusBadge status={log.status} />
                      ) : (
                        <div className="space-y-1">
                          <p className="text-sm font-medium tabular-nums text-slate-900">
                            {formatTimeId(log.check_in_at, timezone)}
                          </p>
                          {showLocalInZone && (
                            <p className="text-[11px] text-slate-500">
                              Lokal:{' '}
                              {formatTimeId(
                                log.check_in_at,
                                row.check_in_timezone!
                              )}
                            </p>
                          )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell>
                      {!log || isExcusedOrSick ? (
                        <span className="text-xs text-slate-400">-</span>
                      ) : log.check_out_at ? (
                        <div className="space-y-1">
                          <p className="text-sm font-medium tabular-nums text-slate-900">
                            {formatTimeId(log.check_out_at, timezone)}
                          </p>
                          {showLocalOutZone && (
                            <p className="text-[11px] text-slate-500">
                              Lokal:{' '}
                              {formatTimeId(
                                log.check_out_at,
                                row.check_out_timezone!
                              )}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">
                          Belum Pulang
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="text-sm text-slate-700">
                      {log && status === 'complete'
                        ? formatWorkDurationId(log.work_duration_minutes)
                        : '-'}
                    </TableCell>

                    <TableCell>
                      {!log ? (
                        <span className="text-xs text-slate-400">-</span>
                      ) : (
                        <div className="space-y-2">
                          <LocationCell
                            label={
                              status === 'complete' ? 'Masuk' : undefined
                            }
                            locationName={log.check_in_location_name}
                            dms={log.check_in_dms}
                            lat={log.check_in_latitude}
                            lng={log.check_in_longitude}
                          />
                          <LocationCell
                            label={
                              status === 'complete' ? 'Pulang' : undefined
                            }
                            locationName={log.check_out_location_name}
                            dms={log.check_out_dms}
                            lat={log.check_out_latitude}
                            lng={log.check_out_longitude}
                          />
                          {log.check_in_latitude === null &&
                            log.check_out_latitude === null && (
                              <span className="text-xs text-slate-400">-</span>
                            )}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {status === 'absent' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onManualCheckIn(employee.id)}
                          >
                            <Plus className="mr-1 h-3.5 w-3.5" />
                            Catat
                          </Button>
                        )}
                        {status === 'check_in_only' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onManualCheckOut(employee.id)}
                          >
                            <LogOut className="mr-1 h-3.5 w-3.5" />
                            Pulang
                          </Button>
                        )}
                        {status === 'check_out_only' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onManualCheckIn(employee.id)}
                          >
                            <LogIn className="mr-1 h-3.5 w-3.5" />
                            Masuk
                          </Button>
                        )}
                        {log && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onPreviewPhoto(log)}
                          >
                            <Eye className="mr-1 h-3.5 w-3.5" />
                            Lihat Foto
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
