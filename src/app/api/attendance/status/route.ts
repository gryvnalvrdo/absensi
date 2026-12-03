import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { getDailyCompletionStatus } from '@/lib/attendance/dailyState';
import {
  calculateWorkDurationMinutes,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import { resolveIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { findEmployeeByNormalizedName } from '@/lib/supabase/employeeLookup';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import {
  fetchAppSettings,
  toPublicOfficeSettings,
} from '@/lib/supabase/settingsHelper';
import type {
  AttendanceLog,
  AttendanceStatusResponse,
  DailyPhase,
  EmployeePublic,
} from '@/types/attendance';

const querySchema = z
  .object({
    employeeId: z.string().uuid('ID anggota tidak valid.').optional(),
    fullName: z
      .string()
      .trim()
      .min(2, 'Nama minimal 2 karakter.')
      .max(120)
      .optional(),
    tz: z.string().trim().max(64).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
  })
  .refine((v) => Boolean(v.employeeId || v.fullName), {
    message: 'Parameter fullName atau employeeId wajib diisi.',
  });

export async function GET(request: Request) {
  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503
    );
  }

  const { searchParams } = new URL(request.url);
  const rawEmployeeId = searchParams.get('employeeId')?.trim();
  const rawFullName = searchParams.get('fullName')?.trim();
  const rawTz = searchParams.get('tz')?.trim();
  const rawLat = searchParams.get('lat')?.trim();
  const rawLng = searchParams.get('lng')?.trim();

  const parsed = querySchema.safeParse({
    employeeId: rawEmployeeId || undefined,
    fullName: rawFullName || undefined,
    tz: rawTz || undefined,
    lat: rawLat || undefined,
    lng: rawLng || undefined,
  });

  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Parameter pencarian tidak valid.',
      400
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const settings = await fetchAppSettings();
    const now = new Date();

    const effectiveTimezone = resolveIndonesianTimezone({
      latitude: parsed.data.lat,
      longitude: parsed.data.lng,
      clientTimezone: parsed.data.tz,
      fallbackTimezone: settings.timezone,
    });

    const employeeLookup = parsed.data.employeeId
      ? await adminClient
          .from('employees')
          .select('id, full_name, position, is_active, pin_hash')
          .eq('id', parsed.data.employeeId)
          .maybeSingle()
      : await findEmployeeByNormalizedName(adminClient, parsed.data.fullName!);

    if (employeeLookup.error) {
      return apiError('Gagal memeriksa data anggota.', 500);
    }

    const employeeRow = employeeLookup.data;

    if (!employeeRow) {
      const payload: AttendanceStatusResponse = {
        found: false,
        employee: null,
        settings: toPublicOfficeSettings(settings),
        phase: 'needs_check_in',
        completionStatus: 'absent',
        effectiveTimezone,
        actionType: 'check_in',
        canSubmit: true,
        blockReason: null,
        todayLog: null,
        workDurationMinutes: null,
        serverNow: now.toISOString(),
      };
      return apiOk(payload);
    }

    if (!employeeRow.is_active) {
      return apiError(
        'Akun anggota sedang dinonaktifkan. Hubungi Admin untuk mengaktifkan kembali.',
        403
      );
    }

    const { dateStr } = getLocalDateTimeParts(now, effectiveTimezone);

    const { data: logData, error: logError } = await adminClient
      .from('attendance_logs')
      .select('*')
      .eq('employee_id', employeeRow.id)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (logError) {
      return apiError('Gagal memeriksa status absensi hari ini.', 500);
    }

    const todayLog = (logData as AttendanceLog | null) ?? null;
    const completionStatus = getDailyCompletionStatus(todayLog);

    let phase: DailyPhase = 'needs_check_in';
    let actionType: AttendanceStatusResponse['actionType'] = 'check_in';
    let canSubmit = true;
    let blockReason: string | null = null;

    switch (completionStatus) {
      case 'complete':
        phase = 'completed';
        actionType = null;
        canSubmit = false;
        break;
      case 'excused':
      case 'sick':
        phase = 'excused_or_sick';
        actionType = null;
        canSubmit = false;
        blockReason =
          completionStatus === 'excused'
            ? 'Status Anda hari ini tercatat Izin oleh Admin.'
            : 'Status Anda hari ini tercatat Sakit oleh Admin.';
        break;
      case 'check_in_only':
        phase = 'needs_check_out';
        actionType = 'check_out';
        canSubmit = true;
        break;
      case 'check_out_only':
      case 'absent':
        phase = 'needs_check_in';
        actionType = 'check_in';
        canSubmit = true;
        break;
    }

    const workDurationMinutes =
      completionStatus === 'complete' && todayLog
        ? calculateWorkDurationMinutes(
            todayLog.check_in_at,
            todayLog.check_out_at
          )
        : null;

    const payload: AttendanceStatusResponse = {
      found: true,
      employee: {
        id: employeeRow.id as string,
        full_name: employeeRow.full_name as string,
        position: employeeRow.position as string,
      } satisfies EmployeePublic,
      settings: toPublicOfficeSettings(settings),
      phase,
      completionStatus,
      effectiveTimezone,
      actionType,
      canSubmit,
      blockReason,
      todayLog,
      workDurationMinutes,
      serverNow: now.toISOString(),
    };

    return apiOk(payload);
  } catch (err) {
    console.error('GET /api/attendance/status error:', err);
    return apiError('Terjadi kesalahan saat memeriksa status absensi.', 500);
  }
}
