import 'server-only';
import {
  ATTENDANCE_REALTIME_EVENT,
  ATTENDANCE_REALTIME_TOPIC,
  type AttendanceBroadcastPayload,
} from '@/lib/realtime/constants';
import {
  getSupabaseServiceRoleKey,
  getSupabaseUrl,
} from '@/lib/supabase/env';

/**
 * Mengirim sinyal pembaruan ringan (tanpa PII) melalui Supabase Realtime HTTP Broadcast
 * agar dashboard admin langsung melakukan refresh otomatis saat ada absensi masuk/pulang
 * atau perubahan data anggota.
 */
export async function broadcastAttendanceChange(
  input: Omit<AttendanceBroadcastPayload, 'ts'>
): Promise<void> {
  const supabaseUrl = getSupabaseUrl();
  const serviceKey = getSupabaseServiceRoleKey();
  if (!supabaseUrl || !serviceKey) {
    return;
  }

  const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/realtime/v1/api/broadcast`;
  const payload: AttendanceBroadcastPayload = {
    ...input,
    ts: Date.now(),
  };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: [
          {
            topic: ATTENDANCE_REALTIME_TOPIC,
            event: ATTENDANCE_REALTIME_EVENT,
            payload,
          },
        ],
      }),
      signal: AbortSignal.timeout(2500),
    });

    if (!res.ok) {
      console.warn(
        `[realtime] broadcast returned HTTP ${res.status}`
      );
    }
  } catch (err) {
    console.warn('[realtime] broadcast failed:', err);
  }
}
