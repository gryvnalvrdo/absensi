'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ATTENDANCE_REALTIME_EVENT,
  ATTENDANCE_REALTIME_TOPIC,
  type AttendanceBroadcastPayload,
} from '@/lib/realtime/constants';
import { createBrowserSupabaseClient } from '@/lib/supabase/client';
import type { ApiResponse } from '@/types/attendance';

export type RealtimeConnectionState = 'live' | 'connecting' | 'polling';

interface UseRealtimeAttendanceOptions {
  activeDate: string;
  enabled?: boolean;
  onChangeDetected: (source: 'realtime' | 'pulse') => void;
}

interface PulseResponse {
  date: string;
  fingerprint: string;
  serverNow: string;
}

const PULSE_INTERVAL_MS = 12_000;
const DEBOUNCE_REFRESH_MS = 350;

export function useRealtimeAttendance({
  activeDate,
  enabled = true,
  onChangeDetected,
}: UseRealtimeAttendanceOptions): {
  connectionState: RealtimeConnectionState;
} {
  const [connectionState, setConnectionState] =
    useState<RealtimeConnectionState>('connecting');

  const onChangeRef = useRef(onChangeDetected);
  const activeDateRef = useRef(activeDate);

  useEffect(() => {
    onChangeRef.current = onChangeDetected;
    activeDateRef.current = activeDate;
  }, [onChangeDetected, activeDate]);

  const lastFingerprintRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  const scheduleRefresh = useCallback((source: 'realtime' | 'pulse') => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      onChangeRef.current(source);
    }, DEBOUNCE_REFRESH_MS);
  }, []);

  useEffect(() => {
    lastFingerprintRef.current = null;
  }, [activeDate]);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let cleanupChannel: (() => void) | undefined;

    try {
      const supabase = createBrowserSupabaseClient();
      const channel = supabase
        .channel(ATTENDANCE_REALTIME_TOPIC, {
          config: { broadcast: { self: false } },
        })
        .on<AttendanceBroadcastPayload>(
          'broadcast',
          { event: ATTENDANCE_REALTIME_EVENT },
          (msg) => {
            const eventDate = msg.payload?.date ?? '';
            const current = activeDateRef.current;
            if (!eventDate || !current || eventDate === current) {
              scheduleRefresh('realtime');
            }
          }
        )
        .subscribe((status) => {
          if (cancelled) return;
          if (status === 'SUBSCRIBED') {
            setConnectionState('live');
          } else if (
            status === 'CHANNEL_ERROR' ||
            status === 'TIMED_OUT' ||
            status === 'CLOSED'
          ) {
            setConnectionState('polling');
          } else {
            setConnectionState('connecting');
          }
        });

      cleanupChannel = () => {
        void supabase.removeChannel(channel);
      };
    } catch {
      window.setTimeout(() => {
        if (!cancelled) {
          setConnectionState('polling');
        }
      }, 0);
    }

    const checkPulse = async () => {
      if (cancelled || document.visibilityState !== 'visible') {
        return;
      }
      try {
        const current = activeDateRef.current;
        const query = current ? `?date=${encodeURIComponent(current)}` : '';
        const res = await fetch(`/api/admin/logs/pulse${query}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = (await res.json()) as ApiResponse<PulseResponse>;
        if (!json.success || !json.data) return;

        const nextFingerprint = json.data.fingerprint;
        if (
          lastFingerprintRef.current !== null &&
          lastFingerprintRef.current !== nextFingerprint
        ) {
          scheduleRefresh('pulse');
        }
        lastFingerprintRef.current = nextFingerprint;
      } catch {
        // Abaikan error jaringan sesaat saat memeriksa pulse
      }
    };

    void checkPulse();
    const interval = window.setInterval(() => {
      void checkPulse();
    }, PULSE_INTERVAL_MS);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkPulse();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      cleanupChannel?.();
    };
  }, [enabled, scheduleRefresh]);

  return { connectionState };
}
