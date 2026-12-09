import 'server-only';

import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import type { AppSettings, PublicOfficeSettings } from '@/types/attendance';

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
      .select('*')
      .eq('id', 1)
      .single();

    if (error || !data) {
      throw new Error(
        'Pengaturan lokasi dan jam kerja belum ditemukan di database (app_settings).'
      );
    }

    const row = data as AppSettings;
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
