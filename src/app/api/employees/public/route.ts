import { apiError, apiOk } from '@/lib/apiResponse';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import {
  fetchAppSettings,
  toPublicOfficeSettings,
} from '@/lib/supabase/settingsHelper';
import type { EmployeePublic } from '@/types/attendance';

export async function GET() {
  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const [employeesResult, settings] = await Promise.all([
      adminClient
        .from('employees')
        .select('id, full_name, position')
        .eq('is_active', true)
        .order('full_name', { ascending: true }),
      fetchAppSettings(),
    ]);

    if (employeesResult.error) {
      return apiError('Gagal memuat daftar anggota dari database.', 500);
    }

    return apiOk({
      employees: (employeesResult.data ?? []) as EmployeePublic[],
      settings: toPublicOfficeSettings(settings),
      serverNow: new Date().toISOString(),
    });
  } catch (err) {
    console.error('GET /api/employees/public error:', err);
    return apiError('Terjadi kesalahan saat memuat data awal absensi.', 500);
  }
}
