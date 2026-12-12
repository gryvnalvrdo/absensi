import 'server-only';
import {
  DEFAULT_ATTENDANCE_POLICY,
  DEFAULT_OFFICE_LOCATIONS,
  parseClockToSeconds,
  toPublicGeofencePolicy,
  toPublicSchedulePolicy,
  type AttendancePolicyConfig,
  type OfficeHoliday,
  type OfficeLocation,
} from '@/lib/attendance/policyConfig';
import { parseGoogleMapsCoords } from '@/lib/geo/geofence';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { invalidateAppSettingsCache } from '@/lib/supabase/settingsHelper';

export { toPublicGeofencePolicy, toPublicSchedulePolicy };

const CONFIG_BUCKET = 'app-config';
const POLICY_PATH = 'attendance-policy.json';
const POLICY_CACHE_TTL_MS = 30_000;
const ALLOWED_RETENTION_DAYS = new Set([0, 30, 60, 90, 180]);

let cachedPolicy: { value: AttendancePolicyConfig; expiresAt: number } | null =
  null;
let inFlightPolicy: Promise<AttendancePolicyConfig> | null = null;

export function invalidateAttendancePolicyCache(): void {
  cachedPolicy = null;
}

async function ensureConfigBucket(
  adminClient: ReturnType<typeof createAdminSupabaseClient>
): Promise<void> {
  const { error } = await adminClient.storage.createBucket(CONFIG_BUCKET, {
    public: false,
    fileSizeLimit: 65_536,
    allowedMimeTypes: ['application/json'],
  });
  if (
    error &&
    !error.message.toLowerCase().includes('already exists') &&
    !error.message.toLowerCase().includes('duplicate')
  ) {
    console.warn('[attendance-policy] createBucket warning:', error.message);
  }
}

function sanitizeClock(
  value: string | undefined,
  fallback: string
): string {
  return value && parseClockToSeconds(value) !== null ? value.trim() : fallback;
}

function sanitizeOfficeLocations(rawList: unknown): OfficeLocation[] {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return DEFAULT_OFFICE_LOCATIONS.map((o) => ({ ...o }));
  }

  const seenIds = new Set<string>();
  const sanitized: OfficeLocation[] = [];

  for (let idx = 0; idx < rawList.length && sanitized.length < 20; idx += 1) {
    const item = rawList[idx] as Partial<OfficeLocation> | null;
    if (!item || typeof item !== 'object') continue;

    const name =
      typeof item.name === 'string' && item.name.trim().length >= 2
        ? item.name.trim().slice(0, 80)
        : `Kantor ${idx + 1}`;
    const lat = Number(item.latitude);
    const lng = Number(item.longitude);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      (lat === 0 && lng === 0)
    ) {
      continue;
    }

    const rawRadius = Number(item.radiusMeters);
    const radiusMeters = Number.isFinite(rawRadius)
      ? Math.max(5, Math.min(5000, Math.round(rawRadius)))
      : 50;

    let id =
      typeof item.id === 'string' && item.id.trim().length > 0
        ? item.id.trim().slice(0, 64)
        : `kantor-${idx + 1}`;
    if (seenIds.has(id)) {
      id = `${id}-${idx + 1}`;
    }
    seenIds.add(id);

    const rawMapsUrl =
      typeof item.mapsUrl === 'string' ? item.mapsUrl.trim().slice(0, 500) : '';
    const mapsUrl =
      rawMapsUrl.length > 0 &&
      (/^https?:\/\//i.test(rawMapsUrl) ||
        Boolean(parseGoogleMapsCoords(rawMapsUrl)))
        ? rawMapsUrl
        : undefined;

    sanitized.push({
      id,
      name,
      latitude: lat,
      longitude: lng,
      radiusMeters,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
      ...(mapsUrl ? { mapsUrl } : {}),
    });
  }

  return sanitized.length > 0
    ? sanitized
    : DEFAULT_OFFICE_LOCATIONS.map((o) => ({ ...o }));
}

function normalizeDateOrNull(val: unknown): string | null {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())
    ? val.trim()
    : null;
}

function sanitizeHolidays(rawList: unknown): OfficeHoliday[] {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return [];
  }
  const byDate = new Map<string, OfficeHoliday>();
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i] as Partial<OfficeHoliday> | null;
    if (!item || typeof item !== 'object') continue;
    const date = normalizeDateOrNull(item.date);
    if (!date) continue;
    const rawName = typeof item.name === 'string' ? item.name.trim() : '';
    const name = rawName.length > 0 ? rawName.slice(0, 80) : 'Hari Libur';
    byDate.set(date, { date, name });
  }
  return Array.from(byDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );
}

function sanitizeExcludedDates(rawList: unknown): string[] {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return [];
  }
  const dates = new Set<string>();
  for (let i = 0; i < rawList.length; i += 1) {
    const date = normalizeDateOrNull(rawList[i]);
    if (date) dates.add(date);
  }
  return Array.from(dates).sort((a, b) => a.localeCompare(b));
}

function normalizePolicy(
  raw: Partial<AttendancePolicyConfig> | null
): AttendancePolicyConfig {
  const companyName =
    typeof raw?.companyName === 'string' && raw.companyName.trim().length >= 2
      ? raw.companyName.trim().slice(0, 80)
      : DEFAULT_ATTENDANCE_POLICY.companyName;

  const retention =
    typeof raw?.photoRetentionDays === 'number' &&
    ALLOWED_RETENTION_DAYS.has(raw.photoRetentionDays)
      ? raw.photoRetentionDays
      : DEFAULT_ATTENDANCE_POLICY.photoRetentionDays;

  const rawMaxAcc = Number(raw?.maxGpsAccuracyMeters);
  const maxGpsAccuracyMeters =
    Number.isFinite(rawMaxAcc) && rawMaxAcc >= 0
      ? Math.min(5000, Math.round(rawMaxAcc))
      : DEFAULT_ATTENDANCE_POLICY.maxGpsAccuracyMeters;

  const geofenceExemptEmployeeIds = Array.isArray(raw?.geofenceExemptEmployeeIds)
    ? Array.from(
        new Set(
          raw.geofenceExemptEmployeeIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0
          )
        )
      )
    : [];

  return {
    companyName,
    enforceSchedule:
      typeof raw?.enforceSchedule === 'boolean'
        ? raw.enforceSchedule
        : DEFAULT_ATTENDANCE_POLICY.enforceSchedule,
    lockCheckInWindow:
      typeof raw?.lockCheckInWindow === 'boolean'
        ? raw.lockCheckInWindow
        : DEFAULT_ATTENDANCE_POLICY.lockCheckInWindow,
    lateAfterTime: sanitizeClock(
      raw?.lateAfterTime,
      DEFAULT_ATTENDANCE_POLICY.lateAfterTime
    ),
    lockCheckOutBeforeStart:
      typeof raw?.lockCheckOutBeforeStart === 'boolean'
        ? raw.lockCheckOutBeforeStart
        : DEFAULT_ATTENDANCE_POLICY.lockCheckOutBeforeStart,
    checkInStartTime: sanitizeClock(
      raw?.checkInStartTime,
      DEFAULT_ATTENDANCE_POLICY.checkInStartTime
    ),
    checkInEndTime: sanitizeClock(
      raw?.checkInEndTime,
      DEFAULT_ATTENDANCE_POLICY.checkInEndTime
    ),
    checkOutStartTime: sanitizeClock(
      raw?.checkOutStartTime,
      DEFAULT_ATTENDANCE_POLICY.checkOutStartTime
    ),
    enforceGeofence:
      typeof raw?.enforceGeofence === 'boolean'
        ? raw.enforceGeofence
        : DEFAULT_ATTENDANCE_POLICY.enforceGeofence,
    maxGpsAccuracyMeters,
    officeLocations: sanitizeOfficeLocations(raw?.officeLocations),
    geofenceExemptEmployeeIds,
    holidays: sanitizeHolidays(raw?.holidays),
    useNationalHolidays:
      typeof raw?.useNationalHolidays === 'boolean'
        ? raw.useNationalHolidays
        : DEFAULT_ATTENDANCE_POLICY.useNationalHolidays,
    includeCutiBersama:
      typeof raw?.includeCutiBersama === 'boolean'
        ? raw.includeCutiBersama
        : DEFAULT_ATTENDANCE_POLICY.includeCutiBersama,
    excludedNationalHolidayDates: sanitizeExcludedDates(
      raw?.excludedNationalHolidayDates
    ),
    webPushEnabled:
      typeof raw?.webPushEnabled === 'boolean'
        ? raw.webPushEnabled
        : DEFAULT_ATTENDANCE_POLICY.webPushEnabled,
    morningReminderTime: sanitizeClock(
      raw?.morningReminderTime,
      DEFAULT_ATTENDANCE_POLICY.morningReminderTime
    ),
    eveningReminderTime: sanitizeClock(
      raw?.eveningReminderTime,
      DEFAULT_ATTENDANCE_POLICY.eveningReminderTime
    ),
    lastMorningPushDate: normalizeDateOrNull(raw?.lastMorningPushDate),
    lastEveningPushDate: normalizeDateOrNull(raw?.lastEveningPushDate),
    enforceSingleDevicePerDay:
      typeof raw?.enforceSingleDevicePerDay === 'boolean'
        ? raw.enforceSingleDevicePerDay
        : DEFAULT_ATTENDANCE_POLICY.enforceSingleDevicePerDay,
    photoRetentionDays: retention,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

export async function loadAttendancePolicy(options?: {
  bypassCache?: boolean;
  strictRead?: boolean;
}): Promise<AttendancePolicyConfig> {
  // Never publish absences (or overwrite holidays) using a fallback from a failed read.
  const bypassCache = options?.bypassCache || options?.strictRead;
  if (!bypassCache && cachedPolicy && cachedPolicy.expiresAt > Date.now()) {
    return structuredClone(cachedPolicy.value);
  }

  if (!bypassCache && inFlightPolicy) {
    return structuredClone(await inFlightPolicy);
  }

  const run = async (): Promise<AttendancePolicyConfig> => {
    const adminClient = createAdminSupabaseClient();
    let parsed: Partial<AttendancePolicyConfig> | null = null;

    try {
      const { data, error } = await adminClient.storage
        .from(CONFIG_BUCKET)
        .download(POLICY_PATH);

      if (options?.strictRead && !data) {
        const status = error && 'statusCode' in error ? String(error.statusCode) : '';
        const missing = error?.name === 'StorageApiError' && (
          status === 'NoSuchKey' || status === 'NoSuchBucket' ||
          (status === '404' && /^(?:Object|Bucket) not found$/i.test(error.message))
        );
        if (!missing) throw error ?? new Error('Data kalender HR tidak tersedia.');
      }
      if (!error && data) {
        const text = await data.text();
        parsed = JSON.parse(text) as Partial<AttendancePolicyConfig>;
        if (options?.strictRead && (!parsed || typeof parsed !== 'object' ||
            Array.isArray(parsed) || (parsed.holidays !== undefined && !Array.isArray(parsed.holidays)) ||
            (parsed.excludedNationalHolidayDates !== undefined && !Array.isArray(parsed.excludedNationalHolidayDates)))) {
          throw new Error('Format kalender HR tidak valid.');
        }
      }
    } catch (error) {
      if (options?.strictRead) throw error;
      parsed = null;
    }

    const normalized = normalizePolicy(parsed);
    cachedPolicy = {
      value: normalized,
      expiresAt: Date.now() + POLICY_CACHE_TTL_MS,
    };
    return normalized;
  };

  if (bypassCache) {
    return structuredClone(await run());
  }

  inFlightPolicy = run().finally(() => {
    inFlightPolicy = null;
  });

  return structuredClone(await inFlightPolicy);
}

// Never apply a fallback retention period when Storage or the config is unreadable.
export async function readPhotoRetentionDays(): Promise<number> {
  const { data, error } = await createAdminSupabaseClient().storage
    .from(CONFIG_BUCKET).download(POLICY_PATH);
  if (error || !data) throw new Error('Kebijakan retensi foto belum tersedia.');
  const days: unknown = JSON.parse(await data.text())?.photoRetentionDays;
  if (typeof days !== 'number' || !ALLOWED_RETENTION_DAYS.has(days)) {
    throw new Error('Masa simpan foto belum ditetapkan.');
  }
  return days;
}

export async function saveAttendancePolicy(
  policy: AttendancePolicyConfig
): Promise<AttendancePolicyConfig> {
  const adminClient = createAdminSupabaseClient();
  await ensureConfigBucket(adminClient);

  const next: AttendancePolicyConfig = {
    ...normalizePolicy(policy),
    updatedAt: new Date().toISOString(),
  };

  const buffer = Buffer.from(JSON.stringify(next, null, 2), 'utf8');
  const { error } = await adminClient.storage
    .from(CONFIG_BUCKET)
    .upload(POLICY_PATH, buffer, {
      upsert: true,
      contentType: 'application/json',
      cacheControl: '0',
    });

  if (error) {
    throw new Error(`Gagal menyimpan kebijakan absensi: ${error.message}`);
  }

  // Selaraskan office_name di app_settings agar tetap konsisten
  await adminClient
    .from('app_settings')
    .update({ office_name: next.companyName })
    .eq('id', 1);

  cachedPolicy = {
    value: structuredClone(next),
    expiresAt: Date.now() + POLICY_CACHE_TTL_MS,
  };
  invalidateAppSettingsCache();

  return structuredClone(next);
}
