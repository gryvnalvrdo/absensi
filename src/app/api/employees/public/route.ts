import { apiError, apiOk } from '@/lib/apiResponse';
import {
  loadAttendancePolicy,
  toPublicSchedulePolicy,
} from '@/lib/attendance/policyStore';
import {
  attachDeviceCookie,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';

export async function GET(request: Request) {
  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503
    );
  }

  try {
    const [settings, policy] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
    ]);
    const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);

    const response = apiOk({
      settings: {
        office_name: policy.companyName,
        timezone: settings.timezone,
        schedulePolicy: toPublicSchedulePolicy(policy),
      },
      serverNow: new Date().toISOString(),
    });
    return isNew ? attachDeviceCookie(response, cookieId) : response;
  } catch (err) {
    console.error('GET /api/employees/public error:', err);
    return apiError('Terjadi kesalahan saat memuat pengaturan absensi.', 500);
  }
}
