export interface OfficeLocation {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  enabled: boolean;
  mapsUrl?: string;
}

export interface OfficeHoliday {
  date: string;
  name: string;
}

export interface AttendancePolicyConfig {
  companyName: string;
  enforceSchedule: boolean;
  lockCheckInWindow: boolean;
  lateAfterTime: string;
  lockCheckOutBeforeStart: boolean;
  checkInStartTime: string;
  checkInEndTime: string;
  checkOutStartTime: string;
  enforceGeofence: boolean;
  maxGpsAccuracyMeters: number;
  officeLocations: OfficeLocation[];
  geofenceExemptEmployeeIds: string[];
  holidays: OfficeHoliday[];
  useNationalHolidays: boolean;
  includeCutiBersama: boolean;
  excludedNationalHolidayDates: string[];
  webPushEnabled: boolean;
  morningReminderTime: string;
  eveningReminderTime: string;
  lastMorningPushDate: string | null;
  lastEveningPushDate: string | null;
  photoRetentionDays: number;
  updatedAt: string;
}

export type PublicSchedulePolicy = Pick<
  AttendancePolicyConfig,
  | 'enforceSchedule'
  | 'lockCheckInWindow'
  | 'lateAfterTime'
  | 'lockCheckOutBeforeStart'
  | 'checkInStartTime'
  | 'checkInEndTime'
  | 'checkOutStartTime'
>;

export type PublicGeofencePolicy = Pick<
  AttendancePolicyConfig,
  'enforceGeofence' | 'maxGpsAccuracyMeters' | 'officeLocations'
>;

function resolveDefaultOfficeLocations(): OfficeLocation[] {
  const fallback: OfficeLocation[] = [
    {
      id: 'kantor-amurang',
      name: 'Kantor Amurang',
      latitude: 1.1843826,
      longitude: 124.5738108,
      radiusMeters: 50,
      enabled: true,
      mapsUrl: 'https://www.google.com/maps?q=1.1843826,124.5738108',
    },
    {
      id: 'kantor-kotamobagu',
      name: 'Kantor Kotamobagu',
      latitude: 0.7404942,
      longitude: 124.3141152,
      radiusMeters: 50,
      enabled: true,
      mapsUrl: 'https://www.google.com/maps?q=0.7404942,124.3141152',
    },
  ];

  const rawEnv =
    typeof process !== 'undefined'
      ? process.env.DEFAULT_OFFICE_LOCATIONS_JSON?.trim()
      : undefined;
  if (!rawEnv) {
    return fallback;
  }

  try {
    const parsed = JSON.parse(rawEnv) as OfficeLocation[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Gunakan fallback bila JSON env tidak valid agar absensi tidak terblokir
  }
  return fallback;
}

export const DEFAULT_OFFICE_LOCATIONS: OfficeLocation[] =
  resolveDefaultOfficeLocations();

export const DEFAULT_ATTENDANCE_POLICY: AttendancePolicyConfig = {
  companyName: 'Absensi GMM',
  enforceSchedule: true,
  lockCheckInWindow: false,
  lateAfterTime: '09:00',
  lockCheckOutBeforeStart: true,
  checkInStartTime: '08:30',
  checkInEndTime: '09:00',
  checkOutStartTime: '17:00',
  enforceGeofence: true,
  maxGpsAccuracyMeters: 100,
  officeLocations: DEFAULT_OFFICE_LOCATIONS.map((o) => ({ ...o })),
  geofenceExemptEmployeeIds: [],
  holidays: [],
  useNationalHolidays: true,
  includeCutiBersama: false,
  excludedNationalHolidayDates: [],
  webPushEnabled: true,
  morningReminderTime: '08:30',
  eveningReminderTime: '17:00',
  lastMorningPushDate: null,
  lastEveningPushDate: null,
  photoRetentionDays: 90,
  updatedAt: '',
};

export function parseClockToSeconds(hhmm: string): number | null {
  const match = hhmm.trim().match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number.parseInt(match[1]!, 10);
  const mins = Number.parseInt(match[2]!, 10);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(mins) ||
    hours < 0 ||
    hours > 23 ||
    mins < 0 ||
    mins > 59
  ) {
    return null;
  }
  return hours * 3600 + mins * 60;
}

export function toPublicSchedulePolicy(
  policy: AttendancePolicyConfig
): PublicSchedulePolicy {
  return {
    enforceSchedule: policy.enforceSchedule,
    lockCheckInWindow: policy.lockCheckInWindow,
    lateAfterTime: policy.lateAfterTime,
    lockCheckOutBeforeStart: policy.lockCheckOutBeforeStart,
    checkInStartTime: policy.checkInStartTime,
    checkInEndTime: policy.checkInEndTime,
    checkOutStartTime: policy.checkOutStartTime,
  };
}

export function toPublicGeofencePolicy(
  policy: AttendancePolicyConfig
): PublicGeofencePolicy {
  return {
    enforceGeofence: policy.enforceGeofence,
    maxGpsAccuracyMeters: policy.maxGpsAccuracyMeters,
    officeLocations: policy.officeLocations.filter((o) => o.enabled),
  };
}
