export const ATTENDANCE_REALTIME_TOPIC = 'attendance-live-updates';
export const ATTENDANCE_REALTIME_EVENT = 'attendance_changed';

export type AttendanceBroadcastPayload = {
  date: string;
  source: 'check_in' | 'check_out' | 'employee' | 'telegram';
  ts: number;
};
