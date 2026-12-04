import 'server-only';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  DEFAULT_ATTENDANCE_POLICY,
  parseClockToSeconds,
  toPublicSchedulePolicy,
  type AttendancePolicyConfig,
} from '@/lib/attendance/policyConfig';

export { toPublicSchedulePolicy };

const CONFIG_BUCKET = 'app-config';
const POLICY_PATH = 'attendance-policy.json';
const ALLOWED_RETENTION_DAYS = new Set([0, 30, 60, 90, 180]);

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

function normalizePolicy(
  raw: Partial<AttendancePolicyConfig> | null
): AttendancePolicyConfig {
  const companyName =
    typeof raw?.companyName === 'string' && raw.companyName.trim().length >= 2
      ? raw.companyName.trim().slice(0, 80)
      : DEFAULT_ATTENDANCE_POLICY.companyName;

  const checkInStartTime =
    raw?.checkInStartTime && parseClockToSeconds(raw.checkInStartTime) !== null
      ? raw.checkInStartTime
      : DEFAULT_ATTENDANCE_POLICY.checkInStartTime;

  const checkInEndTime =
    raw?.checkInEndTime && parseClockToSeconds(raw.checkInEndTime) !== null
      ? raw.checkInEndTime
      : DEFAULT_ATTENDANCE_POLICY.checkInEndTime;

  const checkOutStartTime =
    raw?.checkOutStartTime &&
    parseClockToSeconds(raw.checkOutStartTime) !== null
      ? raw.checkOutStartTime
      : DEFAULT_ATTENDANCE_POLICY.checkOutStartTime;

  const retention =
    typeof raw?.photoRetentionDays === 'number' &&
    ALLOWED_RETENTION_DAYS.has(raw.photoRetentionDays)
      ? raw.photoRetentionDays
      : DEFAULT_ATTENDANCE_POLICY.photoRetentionDays;

  return {
    companyName,
    enforceSchedule:
      typeof raw?.enforceSchedule === 'boolean'
        ? raw.enforceSchedule
        : DEFAULT_ATTENDANCE_POLICY.enforceSchedule,
    checkInStartTime,
    checkInEndTime,
    checkOutStartTime,
    enforceSingleDevicePerDay:
      typeof raw?.enforceSingleDevicePerDay === 'boolean'
        ? raw.enforceSingleDevicePerDay
        : DEFAULT_ATTENDANCE_POLICY.enforceSingleDevicePerDay,
    photoRetentionDays: retention,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

export async function loadAttendancePolicy(): Promise<AttendancePolicyConfig> {
  const adminClient = createAdminSupabaseClient();
  let parsed: Partial<AttendancePolicyConfig> | null = null;

  try {
    const { data, error } = await adminClient.storage
      .from(CONFIG_BUCKET)
      .download(POLICY_PATH);

    if (!error && data) {
      const text = await data.text();
      parsed = JSON.parse(text) as Partial<AttendancePolicyConfig>;
    }
  } catch {
    parsed = null;
  }

  return normalizePolicy(parsed);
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

  return next;
}
