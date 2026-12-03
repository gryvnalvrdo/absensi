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
    timezone: settings.timezone,
  };
}
