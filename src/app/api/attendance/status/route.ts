import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import {
  calculateWorkDurationMinutes,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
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
    fullName: z.string().trim().min(2, 'Nama minimal 2 karakter.').max(120).optional(),
  })
  .refine((v) => Boolean(v.employeeId || v.fullName), {
    message: 'Parameter fullName atau employeeId wajib diisi.',
  });

function normalizePersonText(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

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

  const parsed = querySchema.safeParse({
    employeeId: rawEmployeeId || undefined,
    fullName: rawFullName || undefined,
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

    const employeeQuery = parsed.data.employeeId
      ? adminClient
          .from('employees')
          .select('id, full_name, position, is_active')
          .eq('id', parsed.data.employeeId)
          .maybeSingle()
      : adminClient
          .from('employees')
          .select('id, full_name, position, is_active')
          .ilike('full_name', normalizePersonText(parsed.data.fullName!))
          .limit(1)
          .maybeSingle();

    const employeeResult = await employeeQuery;

    if (employeeResult.error) {
      return apiError('Gagal memeriksa data anggota.', 500);
    }

    if (!employeeResult.data) {
      const payload: AttendanceStatusResponse = {
        found: false,
        employee: null,
        settings: toPublicOfficeSettings(settings),
        phase: 'needs_check_in',
        actionType: 'check_in',
        canSubmit: true,
        blockReason: null,
        todayLog: null,
        workDurationMinutes: null,
        serverNow: now.toISOString(),
      };
      return apiOk(payload);
    }

    if (!employeeResult.data.is_active) {
      return apiError(
        'Akun anggota sedang dinonaktifkan. Hubungi Admin untuk mengaktifkan kembali.',
        403
      );
    }

    const { dateStr } = getLocalDateTimeParts(now, settings.timezone);

    const { data: logData, error: logError } = await adminClient
      .from('attendance_logs')
      .select('*')
      .eq('employee_id', employeeResult.data.id)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (logError) {
      return apiError('Gagal memeriksa status absensi hari ini.', 500);
    }

    const todayLog = (logData as AttendanceLog | null) ?? null;

    let phase: DailyPhase = 'needs_check_in';
    let actionType: AttendanceStatusResponse['actionType'] = 'check_in';
    let canSubmit = true;
    let blockReason: string | null = null;

    if (!todayLog) {
      phase = 'needs_check_in';
      actionType = 'check_in';
      canSubmit = true;
    } else if (todayLog.status === 'excused' || todayLog.status === 'sick') {
      phase = 'excused_or_sick';
      actionType = null;
      canSubmit = false;
      blockReason =
        todayLog.status === 'excused'
          ? 'Status Anda hari ini tercatat Izin oleh Admin.'
          : 'Status Anda hari ini tercatat Sakit oleh Admin.';
    } else if (!todayLog.check_out_at) {
      phase = 'needs_check_out';
      actionType = 'check_out';
      canSubmit = true;
    } else {
      phase = 'completed';
      actionType = null;
      canSubmit = false;
    }

    const payload: AttendanceStatusResponse = {
      found: true,
      employee: {
        id: employeeResult.data.id as string,
        full_name: employeeResult.data.full_name as string,
        position: employeeResult.data.position as string,
      } satisfies EmployeePublic,
      settings: toPublicOfficeSettings(settings),
      phase,
      actionType,
      canSubmit,
      blockReason,
      todayLog,
      workDurationMinutes: todayLog
        ? calculateWorkDurationMinutes(todayLog.check_in_at, todayLog.check_out_at)
        : null,
      serverNow: now.toISOString(),
    };

    return apiOk(payload);
  } catch (err) {
    console.error('GET /api/attendance/status error:', err);
    return apiError('Terjadi kesalahan saat memeriksa status absensi.', 500);
  }
}
