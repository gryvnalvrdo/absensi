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
import {
  readConfigDocument,
  saveConfigDocument,
} from '@/lib/supabase/configDocumentStore';
import { invalidateAppSettingsCache } from '@/lib/supabase/settingsHelper';

export { toPublicGeofencePolicy, toPublicSchedulePolicy };

const POLICY_DOC_KEY = 'attendance-policy';
const POLICY_PATH = 'attendance-policy.json';
const POLICY_CACHE_TTL_MS = 30_000;
const ALLOWED_RETENTION_DAYS = new Set([0, 30, 60, 90, 180]);

interface CachedPolicyState {
  value: AttendancePolicyConfig;
  version: number | null;
  expiresAt: number;
}

let cachedPolicy: CachedPolicyState | null = null;
let inFlightPolicy: Promise<{ policy: AttendancePolicyConfig; version: number | null }> | null = null;

export function invalidateAttendancePolicyCache(): void {
  cachedPolicy = null;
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
    photoRetentionDays: retention,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

export async function loadAttendancePolicyWithVersion(options?: {
  bypassCache?: boolean;
  strictRead?: boolean;
}): Promise<{ policy: AttendancePolicyConfig; version: number | null }> {
  // Never publish absences (or overwrite holidays) using a fallback from a failed read.
  const bypassCache = options?.bypassCache || options?.strictRead;
  if (!bypassCache && cachedPolicy && cachedPolicy.expiresAt > Date.now()) {
    return {
      policy: structuredClone(cachedPolicy.value),
      version: cachedPolicy.version,
    };
  }

  if (!bypassCache && inFlightPolicy) {
    const res = await inFlightPolicy;
    return {
      policy: structuredClone(res.policy),
      version: res.version,
    };
  }

  const run = async (): Promise<{
    policy: AttendancePolicyConfig;
    version: number | null;
  }> => {
    const adminClient = createAdminSupabaseClient();
    let parsed: Partial<AttendancePolicyConfig> | null = null;
    let version: number | null = null;

    try {
      const doc = await readConfigDocument<AttendancePolicyConfig>(adminClient, {
        key: POLICY_DOC_KEY,
        legacyStoragePath: POLICY_PATH,
        strictRead: options?.strictRead,
        logTag: 'attendance-policy',
      });
      parsed = doc.data;
      version = doc.version;

      if (
        options?.strictRead &&
        parsed &&
        (Array.isArray(parsed) ||
          (parsed.holidays !== undefined && !Array.isArray(parsed.holidays)) ||
          (parsed.excludedNationalHolidayDates !== undefined &&
            !Array.isArray(parsed.excludedNationalHolidayDates)))
      ) {
        throw new Error('Format kalender HR tidak valid.');
      }
    } catch (error) {
      if (options?.strictRead) throw error;
      parsed = null;
      version = null;
    }

    const normalized = normalizePolicy(parsed);
    cachedPolicy = {
      value: normalized,
      version,
      expiresAt: Date.now() + POLICY_CACHE_TTL_MS,
    };
    return { policy: normalized, version };
  };

  if (bypassCache) {
    const res = await run();
    return {
      policy: structuredClone(res.policy),
      version: res.version,
    };
  }

  inFlightPolicy = run().finally(() => {
    inFlightPolicy = null;
  });

  const res = await inFlightPolicy;
  return {
    policy: structuredClone(res.policy),
    version: res.version,
  };
}

export async function loadAttendancePolicy(options?: {
  bypassCache?: boolean;
  strictRead?: boolean;
}): Promise<AttendancePolicyConfig> {
  const { policy } = await loadAttendancePolicyWithVersion(options);
  return policy;
}

// Never apply a fallback retention period when the config store is unreadable.
export async function readPhotoRetentionDays(): Promise<number> {
  const doc = await readConfigDocument<AttendancePolicyConfig>(
    createAdminSupabaseClient(),
    {
      key: POLICY_DOC_KEY,
      legacyStoragePath: POLICY_PATH,
      strictRead: true,
      logTag: 'attendance-policy',
    }
  );
  if (!doc.data) {
    throw new Error('Kebijakan retensi foto belum tersedia.');
  }
  const days: unknown = doc.data.photoRetentionDays;
  if (typeof days !== 'number' || !ALLOWED_RETENTION_DAYS.has(days)) {
    throw new Error('Masa simpan foto belum ditetapkan.');
  }
  return days;
}

export async function saveAttendancePolicy(
  policy: AttendancePolicyConfig,
  options?: { expectedVersion?: number | null }
): Promise<AttendancePolicyConfig> {
  const adminClient = createAdminSupabaseClient();

  const next: AttendancePolicyConfig = {
    ...normalizePolicy(policy),
    updatedAt: new Date().toISOString(),
  };

  const savedMeta = await saveConfigDocument(adminClient, {
    key: POLICY_DOC_KEY,
    legacyStoragePath: POLICY_PATH,
    data: next,
    expectedVersion: options?.expectedVersion ?? null,
    logTag: 'attendance-policy',
  });

  // Selaraskan office_name di app_settings agar tetap konsisten
  await adminClient
    .from('app_settings')
    .update({ office_name: next.companyName })
    .eq('id', 1);

  cachedPolicy = {
    value: structuredClone(next),
    version: savedMeta.version,
    expiresAt: Date.now() + POLICY_CACHE_TTL_MS,
  };
  invalidateAppSettingsCache();

  return structuredClone(next);
}
