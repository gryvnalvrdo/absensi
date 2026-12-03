'use client';

import { AlertTriangle, ExternalLink, Eye, LogOut, MapPin } from 'lucide-react';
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
  CheckOutStatusBadge,
} from '@/components/shared/StatusBadge';
import { formatTimeId, formatWorkDurationId } from '@/lib/date/timeHelper';
import type {
  AttendanceLogWithEmployee,
  EmployeePublic,
} from '@/types/attendance';

interface AttendanceTableProps {
  logs: AttendanceLogWithEmployee[];
  absentEmployees: EmployeePublic[];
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
    return <span className="text-xs text-slate-400">-</span>;
  }

  return (
    <div className="max-w-[220px] space-y-0.5 text-xs">
      {label && (
        <span className="font-semibold text-slate-500">{label}: </span>
      )}
      <p className="truncate font-medium text-slate-800" title={locationName ?? dms ?? ''}>
        {locationName ?? dms}
      </p>
      {dms && (
        <p className="font-mono text-[10px] text-slate-500">{dms}</p>
      )}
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
  logs,
  absentEmployees,
  timezone,
  onPreviewPhoto,
  onManualCheckOut,
  onManualCheckIn,
}: AttendanceTableProps) {
  return (
    <div className="space-y-6">
      {/* Tampilan Kartu Mobile */}
      <div className="space-y-3 md:hidden">
        {logs.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            Belum ada catatan absensi untuk filter ini.
          </div>
        ) : (
          logs.map((log) => {
            const isExcusedOrSick =
              log.status === 'excused' || log.status === 'sick';
            return (
              <div
                key={log.id}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {log.employee.full_name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {log.employee.position}
                    </p>
                  </div>
                  {log.anomaly_note && (
                    <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100 border-rose-200">
                      <AlertTriangle className="mr-1 h-3 w-3" />
                      Anomali
                    </Badge>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 text-xs">
                  <div>
                    <p className="text-slate-500">Masuk</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-slate-900">
                      {isExcusedOrSick
                        ? '-'
                        : formatTimeId(log.check_in_at, timezone)}
                    </p>
                    <div className="mt-1">
                      <CheckInStatusBadge status={log.status} />
                    </div>
                  </div>
                  <div>
                    <p className="text-slate-500">Pulang</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-slate-900">
                      {log.check_out_at
                        ? formatTimeId(log.check_out_at, timezone)
                        : '-'}
                    </p>
                    <div className="mt-1">
                      {isExcusedOrSick ? (
                        <span className="text-slate-400">-</span>
                      ) : (
                        <CheckOutStatusBadge status={log.check_out_status} />
                      )}
                    </div>
                  </div>
                </div>

                {log.check_in_latitude !== null &&
                  log.check_in_longitude !== null && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs">
                      <p className="flex items-center gap-1 font-medium text-slate-700">
                        <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                        {log.check_in_location_name ?? log.check_in_dms}
                      </p>
                      {log.check_in_dms && (
                        <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                          {log.check_in_dms}
                        </p>
                      )}
                      <a
                        href={`https://www.google.com/maps?q=${log.check_in_latitude},${log.check_in_longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                      >
                        Lihat di Google Maps
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    Durasi:{' '}
                    <strong className="text-slate-800">
                      {isExcusedOrSick
                        ? '-'
                        : formatWorkDurationId(log.work_duration_minutes)}
                    </strong>
                  </span>
                  <div className="flex items-center gap-2">
                    {!isExcusedOrSick && !log.check_out_at && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onManualCheckOut(log.employee_id)}
                      >
                        <LogOut className="mr-1 h-3.5 w-3.5" />
                        Catat Pulang
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onPreviewPhoto(log)}
                    >
                      <Eye className="mr-1 h-3.5 w-3.5" />
                      Lihat Detail
                    </Button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Tampilan Tabel Desktop */}
      <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs md:block">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50/80">
              <TableHead>Nama &amp; Jabatan</TableHead>
              <TableHead>Absen Masuk</TableHead>
              <TableHead>Absen Pulang</TableHead>
              <TableHead>Durasi Kerja</TableHead>
              <TableHead>Lokasi Terdeteksi (Derajat)</TableHead>
              <TableHead>Status Perangkat</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {logs.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-8 text-center text-sm text-slate-500"
                >
                  Belum ada catatan absensi untuk filter ini.
                </TableCell>
              </TableRow>
            ) : (
              logs.map((log) => {
                const isExcusedOrSick =
                  log.status === 'excused' || log.status === 'sick';
                return (
                  <TableRow key={log.id}>
                    <TableCell>
                      <p className="font-semibold text-slate-900">
                        {log.employee.full_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {log.employee.position}
                      </p>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        <p className="text-sm font-medium tabular-nums text-slate-900">
                          {isExcusedOrSick
                            ? '-'
                            : formatTimeId(log.check_in_at, timezone)}
                        </p>
                        <CheckInStatusBadge status={log.status} />
                      </div>
                    </TableCell>
                    <TableCell>
                      {isExcusedOrSick ? (
                        <span className="text-xs text-slate-400">-</span>
                      ) : (
                        <div className="space-y-1">
                          <p className="text-sm font-medium tabular-nums text-slate-900">
                            {log.check_out_at
                              ? formatTimeId(log.check_out_at, timezone)
                              : '-'}
                          </p>
                          <CheckOutStatusBadge status={log.check_out_status} />
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-slate-700">
                      {isExcusedOrSick
                        ? '-'
                        : formatWorkDurationId(log.work_duration_minutes)}
                    </TableCell>
                    <TableCell>
                      <div className="space-y-2">
                        <LocationCell
                          label={log.check_out_at ? 'Masuk' : undefined}
                          locationName={log.check_in_location_name}
                          dms={log.check_in_dms}
                          lat={log.check_in_latitude}
                          lng={log.check_in_longitude}
                        />
                        {log.check_out_at &&
                          log.check_out_latitude !== null &&
                          log.check_out_longitude !== null && (
                            <LocationCell
                              label="Pulang"
                              locationName={log.check_out_location_name}
                              dms={log.check_out_dms}
                              lat={log.check_out_latitude}
                              lng={log.check_out_longitude}
                            />
                          )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {log.anomaly_note ? (
                        <Badge
                          title={log.anomaly_note}
                          className="bg-rose-100 text-rose-800 hover:bg-rose-100 border-rose-200"
                        >
                          <AlertTriangle className="mr-1 h-3 w-3" />
                          Perlu Cek
                        </Badge>
                      ) : (
                        <span className="text-xs text-slate-400">Normal</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {!isExcusedOrSick && !log.check_out_at && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onManualCheckOut(log.employee_id)}
                          >
                            <LogOut className="mr-1 h-3.5 w-3.5" />
                            Pulang
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onPreviewPhoto(log)}
                        >
                          <Eye className="mr-1 h-3.5 w-3.5" />
                          Lihat Foto
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {absentEmployees.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900">
            Belum Absen Masuk ({absentEmployees.length} orang)
          </h3>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {absentEmployees.map((emp) => (
              <div
                key={emp.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {emp.full_name}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {emp.position}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onManualCheckIn(emp.id)}
                  className="shrink-0 bg-white text-xs"
                >
                  Catat
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
