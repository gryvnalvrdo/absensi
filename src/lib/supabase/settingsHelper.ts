import 'server-only';

import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import type { AppSettings, PublicOfficeSettings } from '@/types/attendance';

export async function fetchAppSettings(): Promise<AppSettings> {
  const adminClient = createAdminSupabaseClient();
  const { data, error } = await adminClient
    .from('app_settings')
    .select('*')
    .eq('id', 1)
    .single();

  if (error || !data) {
    throw new Error(
      'Pengaturan lokasi dan jam kerja belum ditemukan di database (app_settings).'
    );
  }

  return data as AppSettings;
}

export function toPublicOfficeSettings(settings: AppSettings): PublicOfficeSettings {
  return {
    office_name: settings.office_name,
    office_lat: settings.office_lat,
    office_lng: settings.office_lng,
    radius_meters: settings.radius_meters,
    open_time: settings.open_time,
    work_start_time: settings.work_start_time,
    late_tolerance_minutes: settings.late_tolerance_minutes,
    checkout_open_time: settings.checkout_open_time,
    work_end_time: settings.work_end_time,
    close_time: settings.close_time,
    min_checkout_minutes: settings.min_checkout_minutes,
    timezone: settings.timezone,
    require_pin: settings.require_pin,
  };
}
