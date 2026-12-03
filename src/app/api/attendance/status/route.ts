import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import {
  calculateWorkDurationMinutes,
  evaluateCheckInWindow,
  evaluateCheckOutWindow,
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

const querySchema = z.object({
  employeeId: z.string().uuid('ID anggota tidak valid.'),
});

export async function GET(request: Request) {
  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503
    );
  }

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    employeeId: searchParams.get('employeeId'),
  });

  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Parameter employeeId tidak valid.',
      400
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const [employeeResult, settings] = await Promise.all([
      adminClient
        .from('employees')
        .select('id, full_name, position, is_active')
        .eq('id', parsed.data.employeeId)
        .maybeSingle(),
      fetchAppSettings(),
    ]);

    if (employeeResult.error || !employeeResult.data) {
      return apiError('Anggota tidak ditemukan.', 404);
    }

    if (!employeeResult.data.is_active) {
      return apiError(
        'Akun anggota sedang dinonaktifkan. Hubungi Admin untuk mengaktifkan kembali.',
        403
      );
    }

    const now = new Date();
    const { dateStr } = getLocalDateTimeParts(now, settings.timezone);

    const { data: logData, error: logError } = await adminClient
      .from('attendance_logs')
      .select('*')
      .eq('employee_id', parsed.data.employeeId)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (logError) {
      return apiError('Gagal memeriksa status absensi hari ini.', 500);
    }

    const todayLog = (logData as AttendanceLog | null) ?? null;

    let phase: DailyPhase = 'needs_check_in';
    let actionType: AttendanceStatusResponse['actionType'] = 'check_in';
    let canSubmit = false;
    let blockReason: string | null = null;

    if (!todayLog) {
      phase = 'needs_check_in';
      actionType = 'check_in';
      const checkInEval = evaluateCheckInWindow(now, settings);
      canSubmit = checkInEval.allowed;
      blockReason = checkInEval.reason ?? null;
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
      const checkOutEval = evaluateCheckOutWindow(
        now,
        todayLog.check_in_at,
        settings
      );
      canSubmit = checkOutEval.allowed;
      blockReason = checkOutEval.reason ?? null;
    } else {
      phase = 'completed';
      actionType = null;
      canSubmit = false;
      blockReason = null;
    }

    const payload: AttendanceStatusResponse = {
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
