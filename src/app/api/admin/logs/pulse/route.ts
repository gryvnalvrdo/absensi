import { apiError, apiOk } from '@/lib/apiResponse';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403
    );
  }

  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const settings = await fetchAppSettings();
    const defaultTimezone =
      normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const { searchParams } = new URL(request.url);
    const rawDate = searchParams.get('date');
    const dateStr =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getLocalDateTimeParts(new Date(), defaultTimezone).dateStr;

    const adminClient = createAdminSupabaseClient();

    const [logsHeadRes, latestLogRes, empHeadRes, latestEmpRes] =
      await Promise.all([
        adminClient
          .from('attendance_logs')
          .select('id', { count: 'exact', head: true })
          .eq('attendance_date', dateStr),
        adminClient
          .from('attendance_logs')
          .select('updated_at')
          .eq('attendance_date', dateStr)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        adminClient
          .from('employees')
          .select('id', { count: 'exact', head: true }),
        adminClient
          .from('employees')
          .select('updated_at')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

    if (
      logsHeadRes.error ||
      latestLogRes.error ||
      empHeadRes.error ||
      latestEmpRes.error
    ) {
      return apiError('Gagal memeriksa pembaruan data absensi.', 500);
    }

    const logsCount = logsHeadRes.count ?? 0;
    const latestLogUpdated =
      (latestLogRes.data?.updated_at as string | undefined) ?? '';
    const empCount = empHeadRes.count ?? 0;
    const latestEmpUpdated =
      (latestEmpRes.data?.updated_at as string | undefined) ?? '';

    const fingerprint = `${dateStr}|l:${logsCount}:${latestLogUpdated}|e:${empCount}:${latestEmpUpdated}`;

    return apiOk(
      {
        date: dateStr,
        fingerprint,
        serverNow: new Date().toISOString(),
      },
      200,
      { 'Cache-Control': 'private, no-store' }
    );
  } catch (err) {
    console.error('GET /api/admin/logs/pulse error:', err);
    return apiError('Gagal memeriksa pembaruan data.', 500);
  }
}
