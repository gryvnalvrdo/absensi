import type { DailyCompletionStatus } from '@/lib/attendance/dailyState';
import type { PublicSchedulePolicy } from '@/lib/attendance/policyConfig';

export type { DailyCompletionStatus };

export type AttendanceActionType = 'check_in' | 'check_out';

export type AttendanceStatus =
  | 'present'
  | 'late'
  | 'manual_admin';

export type CheckOutStatus = 'on_time' | 'early_leave' | 'manual_admin';

export type DailyPhase =
  | 'needs_check_in'
  | 'needs_check_out'
  | 'completed';

export interface EmployeePublic {
  id: string;
  full_name: string;
  position: string;
  office_id?: string | null;
  geofence_exempt?: boolean;
  needs_position?: boolean;
  needs_full_name?: boolean;
  session_verified?: boolean;
}

export interface EmployeeAdmin extends EmployeePublic {
  is_active: boolean;
  required_start_date: string | null;
  detected_office_id?: string | null;
  detected_office_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppSettings {
  id: number;
  office_name: string;
  office_lat: number;
  office_lng: number;
  radius_meters: number;
  open_time: string;
  work_start_time: string;
  late_tolerance_minutes: number;
  checkout_open_time: string;
  work_end_time: string;
  close_time: string;
  min_checkout_minutes: number;
  timezone: string;
  require_pin: boolean;
  updated_at: string;
}

export interface PublicOfficeSettings {
  office_name: string;
  timezone: string;
  schedulePolicy?: PublicSchedulePolicy;
  enforceGeofence?: boolean;
  maxGpsAccuracyMeters?: number;
  vapidPublicKey?: string | null;
}

export interface LocationVerificationResult {
  allowed: boolean;
  exempt?: boolean;
  hasExemptLookup?: boolean;
  officeName: string | null;
  nearestOfficeName: string | null;
  distanceMeters: number | null;
  radiusMeters: number | null;
  reason: string | null;
  timezone: string;
  locationToken: string | null;
  expiresAt: string | null;
  unclaimedCount?: number | null;
}

export interface PublicTodayLogSummary {
  id: string;
  attendance_date: string;
  check_in_at: string;
  check_out_at: string | null;
  is_check_out_only: boolean;
  status?: AttendanceStatus;
  is_late?: boolean;
  late_minutes?: number | null;
  check_in_timezone: string | null;
  check_out_timezone: string | null;
}

export interface AttendanceLog {
  id: string;
  employee_id: string;
  attendance_date: string;
  check_in_at: string;
  check_in_photo_path: string | null;
  status: AttendanceStatus;
  check_in_late_after: string | null;
  check_in_late_minutes: number | null;
  check_in_latitude: number | null;
  check_in_longitude: number | null;
  check_in_gps_accuracy: number | null;
  check_in_distance_meters: number | null;
  check_in_device_hash: string | null;
  check_in_camera_label: string | null;
  check_in_user_agent: string | null;
  check_out_at: string | null;
  check_out_photo_path: string | null;
  check_out_status: CheckOutStatus | null;
  check_out_latitude: number | null;
  check_out_longitude: number | null;
  check_out_gps_accuracy: number | null;
  check_out_distance_meters: number | null;
  check_out_device_hash: string | null;
  check_out_camera_label: string | null;
  check_out_user_agent: string | null;
  anomaly_note: string | null;
  admin_note: string | null;
  is_check_out_only?: boolean;
  created_at: string;
  updated_at: string;
}

export interface AttendanceLogWithEmployee extends AttendanceLog {
  employee: EmployeePublic;
  check_in_photo_url: string | null;
  check_out_photo_url: string | null;
  check_in_location_name: string | null;
  check_out_location_name: string | null;
  check_in_office_name?: string | null;
  check_out_office_name?: string | null;
  check_in_dms: string | null;
  check_out_dms: string | null;
  work_duration_minutes: number | null;
  is_late?: boolean;
  late_minutes?: number | null;
}

export interface DailyAttendanceRow {
  employee: EmployeePublic;
  attendance_date: string;
  completion_status: DailyCompletionStatus;
  log: AttendanceLogWithEmployee | null;
  check_in_timezone: string | null;
  check_out_timezone: string | null;
  office_id?: string | null;
  office_name?: string | null;
  office_source?: 'today_gps' | 'assigned' | 'history_gps' | null;
}

export interface AdminOfficeFilterOption {
  id: string;
  name: string;
  totalCount: number;
  presentCount: number;
  absentCount: number;
}

export interface AttendanceStatusResponse {
  found: boolean;
  employee: EmployeePublic | null;
  settings: PublicOfficeSettings;
  phase: DailyPhase;
  completionStatus: DailyCompletionStatus;
  effectiveTimezone: string;
  actionType: AttendanceActionType | null;
  canSubmit: boolean;
  blockReason: string | null;
  schedule: {
    checkInOpen: boolean;
    checkOutOpen: boolean;
    checkInReason: string | null;
    checkOutReason: string | null;
    checkInLabel?: string;
    checkOutLabel?: string;
    checkInOpensInSeconds?: number | null;
    checkOutOpensInSeconds?: number | null;
    checkInWaitText?: string | null;
    checkOutWaitText?: string | null;
  };
  todayLog: PublicTodayLogSummary | null;
  workDurationMinutes: number | null;
  serverNow: string;
}

export interface AttendanceSubmitResult {
  actionType: AttendanceActionType;
  employee: EmployeePublic;
  log: PublicTodayLogSummary;
  locationName: string;
  matchedOfficeName?: string | null;
  dmsCoords: string;
  workDurationMinutes: number | null;
  timezone: string;
}

export interface AdminDailyStats {
  totalActiveEmployees: number;
  completeCount: number;
  checkInOnlyCount: number;
  checkOutOnlyCount: number;
  absentCount: number;
  lateCount?: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}
