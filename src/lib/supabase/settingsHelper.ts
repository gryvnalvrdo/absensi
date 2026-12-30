import 'server-only';

import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import type { AppSettings, PublicOfficeSettings } from '@/types/attendance';

interface ActiveAppSettingsRow {
  id: number;
  office_name: string;
  timezone: string;
  updated_at: string;
}

const LEGACY_APP_SETTINGS_DEFAULTS: Omit<AppSettings, keyof ActiveAppSettingsRow> = {
  office_lat: 0,
  office_lng: 0,
  radius_meters: 50,
  open_time: '06:00',
  work_start_time: '09:00',
  late_tolerance_minutes: 0,
  checkout_open_time: '17:00',
  work_end_time: '17:00',
  close_time: '23:59',
  min_checkout_minutes: 0,
  require_pin: false,
};

const SETTINGS_CACHE_TTL_MS = 60_000;

let cachedSettings: { value: AppSettings; expiresAt: number } | null = null;
let inFlightSettings: Promise<AppSettings> | null = null;

export function invalidateAppSettingsCache(): void {
  cachedSettings = null;
}

export async function fetchAppSettings(options?: {
  bypassCache?: boolean;
}): Promise<AppSettings> {
  const bypassCache = options?.bypassCache ?? false;
  if (!bypassCache && cachedSettings && cachedSettings.expiresAt > Date.now()) {
    return structuredClone(cachedSettings.value);
  }

  if (!bypassCache && inFlightSettings) {
    return structuredClone(await inFlightSettings);
  }

  const run = async (): Promise<AppSettings> => {
    const adminClient = createAdminSupabaseClient();
    const { data, error } = await adminClient
      .from('app_settings')
      .select('id, office_name, timezone, updated_at')
      .eq('id', 1)
      .single<ActiveAppSettingsRow>();

    if (error || !data) {
      throw new Error(
        'Pengaturan lokasi dan jam kerja belum ditemukan di database (app_settings).'
      );
    }

    const row: AppSettings = {
      ...LEGACY_APP_SETTINGS_DEFAULTS,
      id: data.id,
      office_name: data.office_name,
      timezone: data.timezone,
      updated_at: data.updated_at,
    };
    cachedSettings = {
      value: row,
      expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS,
    };
    return row;
  };

  if (bypassCache) {
    return structuredClone(await run());
  }

  inFlightSettings = run().finally(() => {
    inFlightSettings = null;
  });

  return structuredClone(await inFlightSettings);
}

export function toPublicOfficeSettings(
  settings: AppSettings
): PublicOfficeSettings {
  return {
    office_name: settings.office_name,
    timezone: settings.timezone,
  };
}
