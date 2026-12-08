import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
} from '@/lib/attendance/personName';
import {
  loadAttendancePolicy,
  toPublicSchedulePolicy,
} from '@/lib/attendance/policyStore';
import { RATE_LIMIT_WINDOW_MS } from '@/lib/constants';
import { getPublicVapidKey } from '@/lib/push/pushStore';
import {
  attachDeviceCookie,
  findEmployeeBoundToDevice,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { EmployeePublic } from '@/types/attendance';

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
    const adminClient = createAdminSupabaseClient();
    const [settings, policy, vapidPublicKey, boundRow] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
      getPublicVapidKey(),
      !isNew
        ? findEmployeeBoundToDevice(adminClient, null, cookieId)
        : Promise.resolve(null),
    ]);

    const boundEmployee: EmployeePublic | null = boundRow
      ? {
          id: boundRow.id,
          full_name: boundRow.full_name,
          position: boundRow.position,
          geofence_exempt: false,
          needs_position: isEmployeePositionUnset(boundRow.position),
          needs_full_name: needsEmployeeFullNameInput(
            boundRow.full_name,
            boundRow.position
          ),
          bound_device: true,
          bound_to_other_device: false,
        }
      : null;

    const response = apiOk(
      {
        boundEmployee,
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
