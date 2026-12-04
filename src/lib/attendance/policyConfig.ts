export interface AttendancePolicyConfig {
  companyName: string;
  enforceSchedule: boolean;
  checkInStartTime: string;
  checkInEndTime: string;
  checkOutStartTime: string;
  enforceSingleDevicePerDay: boolean;
  photoRetentionDays: number;
  updatedAt: string;
}

export type PublicSchedulePolicy = Pick<
  AttendancePolicyConfig,
  | 'enforceSchedule'
  | 'checkInStartTime'
  | 'checkInEndTime'
  | 'checkOutStartTime'
>;

export const DEFAULT_ATTENDANCE_POLICY: AttendancePolicyConfig = {
  companyName: 'Absensi Karyawan',
  enforceSchedule: true,
  checkInStartTime: '08:30',
  checkInEndTime: '09:00',
  checkOutStartTime: '17:00',
  enforceSingleDevicePerDay: true,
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
    checkInStartTime: policy.checkInStartTime,
    checkInEndTime: policy.checkInEndTime,
    checkOutStartTime: policy.checkOutStartTime,
  };
}
