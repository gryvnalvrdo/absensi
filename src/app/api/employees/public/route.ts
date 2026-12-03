import { apiError, apiOk } from '@/lib/apiResponse';
import {
  attachDeviceCookie,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import {
  fetchAppSettings,
  toPublicOfficeSettings,
} from '@/lib/supabase/settingsHelper';

export async function GET(request: Request) {
  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503
    );
  }

  try {
    const settings = await fetchAppSettings();
    const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);

    const response = apiOk({
      settings: toPublicOfficeSettings(settings),
      serverNow: new Date().toISOString(),
    });
    return isNew ? attachDeviceCookie(response, cookieId) : response;
  } catch (err) {
    console.error('GET /api/employees/public error:', err);
    return apiError('Terjadi kesalahan saat memuat pengaturan absensi.', 500);
  }
}
