import { Badge } from '@/components/ui/badge';
import type {
  AttendanceStatus,
  CheckOutStatus,
  DailyCompletionStatus,
} from '@/types/attendance';

export function DailyCompletionBadge({
  status,
}: {
  status: DailyCompletionStatus;
}) {
  switch (status) {
    case 'complete':
      return (
        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-emerald-200">
          Lengkap
        </Badge>
      );
    case 'check_in_only':
      return (
        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-amber-200">
          Masuk Saja
        </Badge>
      );
    case 'check_out_only':
      return (
        <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100 border-rose-200">
          Pulang Saja
        </Badge>
      );
    case 'excused':
      return (
        <Badge className="bg-sky-100 text-sky-800 hover:bg-sky-100 border-sky-200">
          Izin
        </Badge>
      );
    case 'sick':
      return (
        <Badge className="bg-purple-100 text-purple-800 hover:bg-purple-100 border-purple-200">
          Sakit
        </Badge>
      );
    case 'absent':
      return (
        <Badge
          variant="outline"
          className="border-slate-300 bg-slate-50 text-slate-600"
        >
          Belum Absen
        </Badge>
      );
  }
}

export function CheckInStatusBadge({ status }: { status: AttendanceStatus }) {
  switch (status) {
    case 'present':
      return (
        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-emerald-200">
          Tepat Waktu
        </Badge>
      );
    case 'late':
      return (
        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-amber-200">
          Terlambat
        </Badge>
      );
    case 'excused':
      return (
        <Badge className="bg-sky-100 text-sky-800 hover:bg-sky-100 border-sky-200">
          Izin
        </Badge>
      );
    case 'sick':
      return (
        <Badge className="bg-purple-100 text-purple-800 hover:bg-purple-100 border-purple-200">
          Sakit
        </Badge>
      );
    case 'manual_admin':
      return (
        <Badge className="bg-slate-100 text-slate-800 hover:bg-slate-100 border-slate-300">
          Input Manual
        </Badge>
      );
  }
}

export function CheckOutStatusBadge({
  status,
}: {
  status: CheckOutStatus | null;
}) {
  if (!status) {
    return (
      <Badge
        variant="outline"
        className="border-slate-300 bg-slate-50 text-slate-600"
      >
        Belum Pulang
      </Badge>
    );
  }

  switch (status) {
    case 'on_time':
      return (
        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-emerald-200">
          Pulang Tepat Waktu
        </Badge>
      );
    case 'early_leave':
      return (
        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-amber-200">
          Pulang Awal
        </Badge>
      );
    case 'manual_admin':
      return (
        <Badge className="bg-slate-100 text-slate-800 hover:bg-slate-100 border-slate-300">
          Pulang Manual
        </Badge>
      );
  }
}
