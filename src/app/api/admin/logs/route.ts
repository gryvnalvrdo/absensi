import { metric } from '@vercel/functions';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import {
  CHECK_OUT_ONLY_MARKER,
  getDailyCompletionStatus,
  hasActualCheckIn,
  hasActualCheckOut,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import { SIGNED_URL_TTL_SECONDS, STORAGE_BUCKET_NAME } from '@/lib/constants';
import {
  calculateWorkDurationMinutes,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import {
  inferIndonesianTimezoneFromCoords,
  resolveIndonesianTimezone,
} from '@/lib/date/timezoneHelper';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import { reverseGeocodeLocation } from '@/lib/geo/reverseGeocode';
import { requireAdmin } from '@/lib/security/authGuard';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type {
  AdminDailyStats,
  AttendanceLog,
  AttendanceLogWithEmployee,
  DailyAttendanceRow,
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
  tz: z.string().trim().max(64).optional(),
  adminNote: z.string().trim().max(300).optional(),
});

function getUtcOffsetString(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    timeZoneName: 'longOffset',
  }).formatToParts(date);
  const offsetPart =
    parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+08:00';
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

    const displayTimezone = resolveIndonesianTimezone({
      clientTimezone: searchParams.get('tz'),
      fallbackTimezone: settings.timezone,
    });

    const rawDate = searchParams.get('date');
    const dateStr =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getLocalDateTimeParts(new Date(), displayTimezone).dateStr;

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
        .order('updated_at', { ascending: false }),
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
    const logByEmployeeId = new Map<string, AttendanceLog>();
    for (const log of rawLogs) {
      logByEmployeeId.set(log.employee_id, log);
    }

    // Gabungkan seluruh anggota aktif + anggota nonaktif yang memiliki log pada tanggal tersebut (tepat 1 baris per anggota)
    const targetEmployees: EmployeePublic[] = [...activeEmployees];
    const activeIdSet = new Set(activeEmployees.map((e) => e.id));
    for (const log of rawLogs) {
      if (!activeIdSet.has(log.employee_id)) {
        targetEmployees.push(
          employeeMap.get(log.employee_id) ?? {
            id: log.employee_id,
            full_name: 'Anggota Nonaktif',
            position: '-',
          }
        );
      }
    }

    // Resolusi Signed URL + nama lokasi secara paralel hanya untuk anggota yang memiliki log
    const enrichedByEmployeeId = new Map<string, AttendanceLogWithEmployee>();
    await Promise.all(
      rawLogs.map(async (log) => {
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

        const completion = getDailyCompletionStatus(log);
        enrichedByEmployeeId.set(log.employee_id, {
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
          work_duration_minutes:
            completion === 'complete'
              ? calculateWorkDurationMinutes(log.check_in_at, log.check_out_at)
              : null,
        });
      })
    );

    const allRows: DailyAttendanceRow[] = targetEmployees.map((emp) => {
      const enrichedLog = enrichedByEmployeeId.get(emp.id) ?? null;
      const completionStatus = getDailyCompletionStatus(enrichedLog);
      return {
        employee: emp,
        attendance_date: dateStr,
        completion_status: completionStatus,
        log: enrichedLog,
        check_in_timezone: enrichedLog
          ? inferIndonesianTimezoneFromCoords(
              enrichedLog.check_in_latitude,
              enrichedLog.check_in_longitude
            )
          : null,
        check_out_timezone: enrichedLog
          ? inferIndonesianTimezoneFromCoords(
              enrichedLog.check_out_latitude,
              enrichedLog.check_out_longitude
            )
          : null,
      };
    });

    // Urutkan: yang sudah ada aktivitas di atas (terbaru dulu), diikuti Belum Absen secara alfabetis
    allRows.sort((a, b) => {
      if (a.log && !b.log) return -1;
      if (!a.log && b.log) return 1;
      if (a.log && b.log) {
        const aTime = new Date(a.log.check_out_at ?? a.log.check_in_at).getTime();
        const bTime = new Date(b.log.check_out_at ?? b.log.check_in_at).getTime();
        return bTime - aTime;
      }
      return a.employee.full_name.localeCompare(b.employee.full_name, 'id');
    });

    const stats: AdminDailyStats = {
      totalActiveEmployees: activeEmployees.length,
      completeCount: allRows.filter((r) => r.completion_status === 'complete')
        .length,
      checkInOnlyCount: allRows.filter(
        (r) => r.completion_status === 'check_in_only'
      ).length,
      checkOutOnlyCount: allRows.filter(
        (r) => r.completion_status === 'check_out_only'
      ).length,
      excusedOrSick: allRows.filter(
        (r) =>
          r.completion_status === 'excused' || r.completion_status === 'sick'
      ).length,
      absentCount: allRows.filter((r) => r.completion_status === 'absent')
        .length,
      anomalyCount: allRows.filter((r) =>
        Boolean(r.log?.anomaly_note && r.log.anomaly_note.trim().length > 0)
      ).length,
    };

    const filteredRows = allRows.filter((row) => {
      if (search) {
        const matchesSearch =
          row.employee.full_name.toLowerCase().includes(search) ||
          row.employee.position.toLowerCase().includes(search);
        if (!matchesSearch) return false;
      }

      switch (statusFilter) {
        case 'complete':
          return row.completion_status === 'complete';
        case 'check_in_only':
          return row.completion_status === 'check_in_only';
        case 'check_out_only':
          return row.completion_status === 'check_out_only';
        case 'excused_or_sick':
          return (
            row.completion_status === 'excused' ||
            row.completion_status === 'sick'
          );
        case 'absent':
          return row.completion_status === 'absent';
        case 'anomaly':
          return Boolean(
            row.log?.anomaly_note && row.log.anomaly_note.trim().length > 0
          );
        default:
          return true;
      }
    });

    return apiOk({
      date: dateStr,
      timezone: displayTimezone,
      stats,
      rows: filteredRows,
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

  const { employeeId, attendanceDate, mode, time, tz, adminNote } = parsed.data;

  try {
    const settings = await fetchAppSettings();
    const targetTimezone = resolveIndonesianTimezone({
      clientTimezone: tz,
      fallbackTimezone: settings.timezone,
    });
    const adminClient = createAdminSupabaseClient();

    const { data: employee, error: empErr } = await adminClient
      .from('employees')
      .select('id, full_name')
      .eq('id', employeeId)
      .maybeSingle();

    if (empErr || !employee) {
      return apiError('Anggota tidak ditemukan.', 404);
    }

    const { data: existingLogRaw } = await adminClient
      .from('attendance_logs')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('attendance_date', attendanceDate)
      .maybeSingle();

    const existingLog = (existingLogRaw as AttendanceLog | null) ?? null;

    if (
      existingLog &&
      (existingLog.status === 'excused' || existingLog.status === 'sick')
    ) {
      return apiError(
        'Status anggota pada tanggal tersebut sudah tercatat Izin/Sakit.',
        409
      );
    }

    if (mode === 'manual_check_out') {
      if (hasActualCheckOut(existingLog)) {
        return apiError(
          'Anggota sudah tercatat absen pulang pada tanggal tersebut.',
          409
        );
      }

      const checkOutIso = time
        ? buildIsoForLocalDateTime(attendanceDate, time, targetTimezone)
        : new Date().toISOString();

      if (existingLog) {
        const combinedAdminNote = [
          existingLog.admin_note,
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

      // Belum ada baris sama sekali -> buat 1 baris Pulang Saja manual
      const { data: insertedOut, error: insertOutErr } = await adminClient
        .from('attendance_logs')
        .insert({
          employee_id: employeeId,
          attendance_date: attendanceDate,
          check_in_at: checkOutIso,
          check_in_photo_path: null,
          status: 'manual_admin',
          check_out_at: checkOutIso,
          check_out_status: 'manual_admin',
          anomaly_note: `${CHECK_OUT_ONLY_MARKER} Pulang manual tanpa absen masuk`,
          admin_note: adminNote
            ? `[Pulang Manual oleh ${auth.session.adminName}] ${adminNote}`
            : `[Pulang Manual oleh ${auth.session.adminName}]`,
        })
        .select('*')
        .single();

      if (insertOutErr) {
        return apiError('Gagal menyimpan catatan pulang manual.', 500);
      }

      metric('admin.manual_entry', 1, { mode });
      return apiOk(insertedOut as AttendanceLog, 201);
    }

    if (mode === 'manual_check_in' && existingLog && isCheckOutOnlyLog(existingLog)) {
      const checkInIso = time
        ? buildIsoForLocalDateTime(attendanceDate, time, targetTimezone)
        : new Date().toISOString();

      const cleanedAnomaly = (existingLog.anomaly_note ?? '')
        .split(' | ')
        .filter((part) => part && !part.includes(CHECK_OUT_ONLY_MARKER))
        .join(' | ');

      const combinedAdminNote = [
        existingLog.admin_note,
        adminNote
          ? `[Masuk Manual: ${auth.session.adminName}] ${adminNote}`
          : `[Masuk Manual oleh ${auth.session.adminName}]`,
      ]
        .filter((v) => v && v.trim().length > 0)
        .join(' | ');

      const { data: updatedIn, error: updateInErr } = await adminClient
        .from('attendance_logs')
        .update({
          check_in_at: checkInIso,
          status: 'manual_admin',
          anomaly_note: cleanedAnomaly || null,
          admin_note: combinedAdminNote,
        })
        .eq('id', existingLog.id)
        .select('*')
        .single();

      if (updateInErr) {
        return apiError('Gagal melengkapi absen masuk manual.', 500);
      }

      metric('admin.manual_entry', 1, { mode });
      return apiOk(updatedIn as AttendanceLog);
    }

    if (existingLog && hasActualCheckIn(existingLog)) {
      return apiError(
        'Anggota sudah memiliki catatan kehadiran pada tanggal tersebut.',
        409
      );
    }

    if (existingLog) {
      return apiError(
        'Anggota sudah memiliki catatan absensi pada tanggal tersebut.',
        409
      );
    }

    const checkInIso =
      mode === 'manual_check_in' && time
        ? buildIsoForLocalDateTime(attendanceDate, time, targetTimezone)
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
