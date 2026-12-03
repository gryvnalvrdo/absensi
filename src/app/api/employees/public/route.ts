import { apiError, apiOk } from '@/lib/apiResponse';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import {
  fetchAppSettings,
  toPublicOfficeSettings,
} from '@/lib/supabase/settingsHelper';

export async function GET() {
  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503
    );
  }

  try {
    const settings = await fetchAppSettings();

    return apiOk({
      settings: toPublicOfficeSettings(settings),
      serverNow: new Date().toISOString(),
    });
  } catch (err) {
    console.error('GET /api/employees/public error:', err);
    return apiError('Terjadi kesalahan saat memuat pengaturan absensi.', 500);
  }
}
