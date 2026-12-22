import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  loadAttendancePolicy,
  toPublicSchedulePolicy,
} from '@/lib/attendance/policyStore';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import { getPublicVapidKey } from '@/lib/push/pushStore';
import {
  attachDeviceCookie,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503,
      NO_STORE
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`public_init:${ip}`, 60, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.',
      429,
      { ...NO_STORE, 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);

  try {
    const [settings, policy, vapidPublicKey] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
      getPublicVapidKey(),
    ]);

    const response = apiOk(
      {
        boundEmployee: null,
        settings: {
          office_name: policy.companyName,
          timezone: settings.timezone,
          schedulePolicy: toPublicSchedulePolicy(policy),
          enforceGeofence: policy.enforceGeofence,
          maxGpsAccuracyMeters: policy.maxGpsAccuracyMeters,
          vapidPublicKey: policy.webPushEnabled ? vapidPublicKey : null,
        },
        serverNow: new Date().toISOString(),
      },
      200,
      NO_STORE
    );
    return isNew ? attachDeviceCookie(response, cookieId) : response;
  } catch (err) {
    console.error('GET /api/employees/public error:', err);
    return apiError(
      'Terjadi kesalahan saat memuat pengaturan absensi.',
      500,
      NO_STORE
    );
  }
}
