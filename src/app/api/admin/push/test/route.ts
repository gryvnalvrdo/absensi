import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { getTimezoneShortLabel } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { sendWebPushReminder } from '@/lib/push/pushStore';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const PUSH_TEST_RATE_WINDOW_MS = 5 * 60_000;
const PUSH_TEST_RATE_MAX = 10;

const testPushSchema = z.object({
  type: z.enum(['morning', 'evening']).default('morning'),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  const auth = await requireAdmin({ strict: true });
  if (!auth.authorized) {
    return auth.response;
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(
    `admin_push_test:${auth.session.user.id}:${ip}`,
    PUSH_TEST_RATE_MAX,
    PUSH_TEST_RATE_WINDOW_MS
  );
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak pengiriman tes notifikasi web. Tunggu beberapa menit lalu coba lagi.',
      429,
      { ...NO_STORE, 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = testPushSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('Jenis uji notifikasi tidak valid.', 400, NO_STORE);
  }

  try {
    const [settings, policy] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
    ]);
    const tz = normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
    const tzLabel = getTimezoneShortLabel(tz);
    const isMorning = parsed.data.type === 'morning';
    const result = await sendWebPushReminder({
      title: isMorning
        ? `[Tes] Pengingat Absen Masuk — ${policy.companyName}`
        : `[Tes] Pengingat Absen Pulang — ${policy.companyName}`,
      body: isMorning
        ? `Jangan lupa absen masuk sebelum pukul ${policy.lateAfterTime} ${tzLabel}.`
        : `Sudah pukul ${policy.checkOutStartTime} ${tzLabel}. Silakan lakukan absen pulang.`,
      url: '/',
      tag: 'absensi-test',
    });

    return apiOk(
      {
        sent: result.sent,
        failed: result.failed,
        removed: result.removed,
        totalSubscribers: result.totalTargets,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    console.error('POST /api/admin/push/test error:', err);
    return apiError('Gagal mengirim tes notifikasi web.', 500, NO_STORE);
  }
}
