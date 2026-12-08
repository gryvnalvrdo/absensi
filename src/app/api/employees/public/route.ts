import { apiError, apiOk } from '@/lib/apiResponse';
import {
  loadAttendancePolicy,
  toPublicGeofencePolicy,
  toPublicSchedulePolicy,
} from '@/lib/attendance/policyStore';
import { getPublicVapidKey } from '@/lib/push/pushStore';
import {
  attachDeviceCookie,
  resolveOrCreateDeviceCookie,
} from '@/lib/security/deviceBinding';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAllRows } from '@/lib/supabase/pagination';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { EmployeePublic } from '@/types/attendance';

export async function GET(request: Request) {
  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const [settings, policy, vapidPublicKey, employeesRes] = await Promise.all([
      fetchAppSettings(),
      loadAttendancePolicy(),
      getPublicVapidKey(),
      fetchAllRows<{ id: string; full_name: string; position: string }>(
        (from, to) =>
          adminClient
            .from('employees')
            .select('id, full_name, position')
            .eq('is_active', true)
            .order('full_name', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
      ),
    ]);

    if (employeesRes.error) {
      return apiError('Gagal memuat daftar anggota aktif.', 500);
    }

    const exemptSet = new Set(policy.geofenceExemptEmployeeIds);
    const employees: EmployeePublic[] = employeesRes.data.map((row) => ({
      id: row.id,
      full_name: row.full_name,
      position: row.position,
      geofence_exempt: exemptSet.has(row.id),
    }));

    const { cookieId, isNew } = resolveOrCreateDeviceCookie(request);

    const response = apiOk({
      employees,
      settings: {
        office_name: policy.companyName,
        timezone: settings.timezone,
        schedulePolicy: toPublicSchedulePolicy(policy),
        geofencePolicy: toPublicGeofencePolicy(policy),
        vapidPublicKey: policy.webPushEnabled ? vapidPublicKey : null,
      },
      serverNow: new Date().toISOString(),
    });
    return isNew ? attachDeviceCookie(response, cookieId) : response;
  } catch (err) {
    console.error('GET /api/employees/public error:', err);
    return apiError('Terjadi kesalahan saat memuat pengaturan absensi.', 500);
  }
}
