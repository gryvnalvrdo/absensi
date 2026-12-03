import { metric } from '@vercel/functions';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { SIGNED_URL_TTL_SECONDS, STORAGE_BUCKET_NAME } from '@/lib/constants';
import {
  calculateWorkDurationMinutes,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import { reverseGeocodeLocation } from '@/lib/geo/reverseGeocode';
import { requireAdmin } from '@/lib/security/authGuard';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type {
  AdminDailyStats,
  AttendanceLog,
  AttendanceLogWithEmployee,
  EmployeePublic,
} from '@/types/attendance';

const manualEntrySchema = z.object({
  employeeId: z.string().uuid('ID anggota tidak valid.'),
  attendanceDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD.'),
  mode: z.enum(['manual_check_in', 'manual_check_out', 'excused', 'sick']),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/, 'Format jam harus HH:MM.')
    .optional(),
  adminNote: z.string().trim().max(300).optional(),
});

function getUtcOffsetString(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    timeZoneName: 'longOffset',
  }).formatToParts(date);
  const offsetPart = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+08:00';
  const match = offsetPart.match(/GMT([+-]\d{2}:\d{2})/);
  return match?.[1] ?? '+08:00';
}

function buildIsoForLocalDateTime(
  dateStr: string,
  timeHm: string,
  timezone: string
): string {
  const approx = new Date(`${dateStr}T${timeHm}:00Z`);
  const offset = getUtcOffsetString(approx, timezone);
  return new Date(`${dateStr}T${timeHm}:00${offset}`).toISOString();
}

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const settings = await fetchAppSettings();
    const { searchParams } = new URL(request.url);

    const rawDate = searchParams.get('date');
    const dateStr =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getLocalDateTimeParts(new Date(), settings.timezone).dateStr;

    const search = (searchParams.get('search') ?? '').trim().toLowerCase();
    const statusFilter = searchParams.get('status') ?? 'all';

    const adminClient = createAdminSupabaseClient();

    const [employeesResult, logsResult] = await Promise.all([
      adminClient
        .from('employees')
        .select('id, full_name, position, is_active')
        .order('full_name', { ascending: true }),
      adminClient
        .from('attendance_logs')
        .select('*')
        .eq('attendance_date', dateStr)
        .order('check_in_at', { ascending: false }),
    ]);

    if (employeesResult.error || logsResult.error) {
      return apiError('Gagal memuat data absensi harian.', 500);
    }

    const allEmployees = (employeesResult.data ?? []) as Array<
      EmployeePublic & { is_active: boolean }
    >;
    const employeeMap = new Map<string, EmployeePublic>();
    const activeEmployees: EmployeePublic[] = [];

    for (const emp of allEmployees) {
      const pub: EmployeePublic = {
        id: emp.id,
        full_name: emp.full_name,
        position: emp.position,
      };
      employeeMap.set(emp.id, pub);
      if (emp.is_active) {
        activeEmployees.push(pub);
      }
    }

    const rawLogs = (logsResult.data ?? []) as AttendanceLog[];
    const loggedEmployeeIds = new Set(rawLogs.map((l) => l.employee_id));

    const stats: AdminDailyStats = {
      totalActiveEmployees: activeEmployees.length,
      presentOnTime: rawLogs.filter((l) => l.status === 'present').length,
      late: rawLogs.filter((l) => l.status === 'late').length,
      checkedOut: rawLogs.filter((l) => Boolean(l.check_out_at)).length,
      notCheckedOut: rawLogs.filter(
        (l) =>
          !l.check_out_at && l.status !== 'excused' && l.status !== 'sick'
      ).length,
      excusedOrSick: rawLogs.filter(
        (l) => l.status === 'excused' || l.status === 'sick'
      ).length,
      notYetCheckedIn: activeEmployees.filter(
        (emp) => !loggedEmployeeIds.has(emp.id)
      ).length,
      anomalyCount: rawLogs.filter(
        (l) => Boolean(l.anomaly_note && l.anomaly_note.trim().length > 0)
      ).length,
    };

    const absentEmployees = activeEmployees.filter((emp) => {
      if (loggedEmployeeIds.has(emp.id)) return false;
      if (!search) return true;
      return (
        emp.full_name.toLowerCase().includes(search) ||
        emp.position.toLowerCase().includes(search)
      );
    });

    const filteredLogs = rawLogs.filter((log) => {
      const emp = employeeMap.get(log.employee_id);
      if (search && emp) {
        const matchesSearch =
          emp.full_name.toLowerCase().includes(search) ||
          emp.position.toLowerCase().includes(search);
        if (!matchesSearch) return false;
      }

      switch (statusFilter) {
        case 'present':
        case 'late':
        case 'excused':
        case 'sick':
        case 'manual_admin':
          return log.status === statusFilter;
        case 'checked_out':
          return Boolean(log.check_out_at);
        case 'not_checked_out':
          return (
            !log.check_out_at &&
            log.status !== 'excused' &&
            log.status !== 'sick'
          );
        case 'anomaly':
          return Boolean(log.anomaly_note && log.anomaly_note.trim().length > 0);
        default:
          return true;
      }
    });

    // Buat Signed URL sementara (5 menit) & resolusi nama lokasi secara paralel
    const enrichedLogs: AttendanceLogWithEmployee[] = await Promise.all(
      filteredLogs.map(async (log) => {
        const hasCheckInCoords =
          log.check_in_latitude !== null && log.check_in_longitude !== null;
        const hasCheckOutCoords =
          log.check_out_latitude !== null && log.check_out_longitude !== null;

        const [inUrlRes, outUrlRes, checkInLocName, checkOutLocName] =
          await Promise.all([
            log.check_in_photo_path
              ? adminClient.storage
                  .from(STORAGE_BUCKET_NAME)
                  .createSignedUrl(
                    log.check_in_photo_path,
                    SIGNED_URL_TTL_SECONDS
                  )
              : Promise.resolve({ data: null }),
            log.check_out_photo_path
              ? adminClient.storage
                  .from(STORAGE_BUCKET_NAME)
                  .createSignedUrl(
                    log.check_out_photo_path,
                    SIGNED_URL_TTL_SECONDS
                  )
              : Promise.resolve({ data: null }),
            hasCheckInCoords
              ? reverseGeocodeLocation(
                  log.check_in_latitude!,
                  log.check_in_longitude!
                )
              : Promise.resolve(null),
            hasCheckOutCoords
              ? reverseGeocodeLocation(
                  log.check_out_latitude!,
                  log.check_out_longitude!
                )
              : Promise.resolve(null),
          ]);

        return {
          ...log,
          employee: employeeMap.get(log.employee_id) ?? {
            id: log.employee_id,
            full_name: 'Anggota Terhapus',
            position: '-',
          },
          check_in_photo_url: inUrlRes.data?.signedUrl ?? null,
          check_out_photo_url: outUrlRes.data?.signedUrl ?? null,
          check_in_location_name: checkInLocName,
          check_out_location_name: checkOutLocName,
          check_in_dms: hasCheckInCoords
            ? formatDecimalToDms(log.check_in_latitude!, log.check_in_longitude!)
            : null,
          check_out_dms: hasCheckOutCoords
            ? formatDecimalToDms(
                log.check_out_latitude!,
                log.check_out_longitude!
              )
            : null,
          work_duration_minutes: calculateWorkDurationMinutes(
            log.check_in_at,
            log.check_out_at
          ),
        };
      })
    );

    return apiOk({
      date: dateStr,
      timezone: settings.timezone,
      stats,
      logs: enrichedLogs,
      absentEmployees,
      employees: activeEmployees,
    });
  } catch (err) {
    console.error('GET /api/admin/logs error:', err);
    return apiError('Terjadi kesalahan saat memuat log absensi.', 500);
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400);
  }

  const parsed = manualEntrySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data input manual tidak valid.',
      400
    );
  }

  const { employeeId, attendanceDate, mode, time, adminNote } = parsed.data;

  try {
    const settings = await fetchAppSettings();
    const adminClient = createAdminSupabaseClient();

    const { data: employee, error: empErr } = await adminClient
      .from('employees')
      .select('id, full_name')
      .eq('id', employeeId)
      .maybeSingle();

    if (empErr || !employee) {
      return apiError('Anggota tidak ditemukan.', 404);
    }

    const { data: existingLog } = await adminClient
      .from('attendance_logs')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('attendance_date', attendanceDate)
      .maybeSingle();

    if (mode === 'manual_check_out') {
      if (!existingLog) {
        return apiError(
          'Anggota belum memiliki catatan absen masuk pada tanggal tersebut.',
          400
        );
      }
      if (existingLog.status === 'excused' || existingLog.status === 'sick') {
        return apiError(
          'Status anggota pada tanggal tersebut adalah Izin/Sakit.',
          400
        );
      }
      if (existingLog.check_out_at) {
        return apiError(
          'Anggota sudah tercatat absen pulang pada tanggal tersebut.',
          409
        );
      }

      const checkOutIso = time
        ? buildIsoForLocalDateTime(attendanceDate, time, settings.timezone)
        : new Date().toISOString();

      const combinedAdminNote = [
        existingLog.admin_note as string | null,
        adminNote
          ? `[Pulang Manual: ${auth.session.adminName}] ${adminNote}`
          : `[Pulang Manual oleh ${auth.session.adminName}]`,
      ]
        .filter((v) => v && v.trim().length > 0)
        .join(' | ');

      const { data: updated, error: updateErr } = await adminClient
        .from('attendance_logs')
        .update({
          check_out_at: checkOutIso,
          check_out_status: 'manual_admin',
          admin_note: combinedAdminNote,
        })
        .eq('id', existingLog.id)
        .select('*')
        .single();

      if (updateErr) {
        return apiError('Gagal menyimpan absen pulang manual.', 500);
      }

      metric('admin.manual_entry', 1, { mode });
      return apiOk(updated as AttendanceLog);
    }

    if (existingLog) {
      return apiError(
        'Anggota sudah memiliki catatan kehadiran pada tanggal tersebut.',
        409
      );
    }

    const checkInIso =
      mode === 'manual_check_in' && time
        ? buildIsoForLocalDateTime(attendanceDate, time, settings.timezone)
        : new Date().toISOString();

    const statusValue =
      mode === 'excused'
        ? 'excused'
        : mode === 'sick'
          ? 'sick'
          : 'manual_admin';

    const notePrefix =
      mode === 'excused'
        ? 'Izin'
        : mode === 'sick'
          ? 'Sakit'
          : 'Input Manual';

    const finalAdminNote = adminNote
      ? `[${notePrefix} oleh ${auth.session.adminName}] ${adminNote}`
      : `[${notePrefix} oleh ${auth.session.adminName}]`;

    const { data: inserted, error: insertErr } = await adminClient
      .from('attendance_logs')
      .insert({
        employee_id: employeeId,
        attendance_date: attendanceDate,
        check_in_at: checkInIso,
        status: statusValue,
        admin_note: finalAdminNote,
      })
      .select('*')
      .single();

    if (insertErr) {
      return apiError('Gagal menyimpan catatan absensi manual.', 500);
    }

    metric('admin.manual_entry', 1, { mode });
    return apiOk(inserted as AttendanceLog, 201);
  } catch (err) {
    console.error('POST /api/admin/logs error:', err);
    return apiError('Terjadi kesalahan saat menyimpan catatan manual.', 500);
  }
}
