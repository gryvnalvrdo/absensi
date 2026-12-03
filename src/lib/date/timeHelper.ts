import type { AppSettings, PublicOfficeSettings } from '@/types/attendance';

export interface LocalDateTimeParts {
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm:ss
  timeSeconds: number;
}

type TimeWindowSettings = Pick<
  AppSettings | PublicOfficeSettings,
  | 'open_time'
  | 'work_start_time'
  | 'late_tolerance_minutes'
  | 'checkout_open_time'
  | 'work_end_time'
  | 'close_time'
  | 'min_checkout_minutes'
  | 'timezone'
>;

export function timeStringToSeconds(timeStr: string): number {
  const parts = timeStr.trim().split(':');
  const hours = Number.parseInt(parts[0] ?? '0', 10);
  const minutes = Number.parseInt(parts[1] ?? '0', 10);
  const seconds = Number.parseInt(parts[2] ?? '0', 10);

  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return 0;
  }
  return hours * 3600 + minutes * 60 + seconds;
}

export function formatTimeShort(timeStr: string): string {
  const parts = timeStr.trim().split(':');
  const hh = (parts[0] ?? '00').padStart(2, '0');
  const mm = (parts[1] ?? '00').padStart(2, '0');
  return `${hh}:${mm}`;
}

export function normalizeTimeForDb(timeStr: string): string {
  const parts = timeStr.trim().split(':');
  const hh = (parts[0] ?? '00').padStart(2, '0');
  const mm = (parts[1] ?? '00').padStart(2, '0');
  const ss = (parts[2] ?? '00').padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function getTimezoneShortLabel(timezone: string): string {
  switch (timezone) {
    case 'Asia/Jakarta':
      return 'WIB';
    case 'Asia/Makassar':
      return 'WITA';
    case 'Asia/Jayapura':
      return 'WIT';
    default:
      return timezone;
  }
}

export function getLocalDateTimeParts(
  date: Date,
  timezone: string
): LocalDateTimeParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const map = new Map<string, string>();
  for (const part of parts) {
    map.set(part.type, part.value);
  }

  const year = map.get('year') ?? '1970';
  const month = map.get('month') ?? '01';
  const day = map.get('day') ?? '01';
  const hour = map.get('hour') ?? '00';
  const minute = map.get('minute') ?? '00';
  const second = map.get('second') ?? '00';

  const dateStr = `${year}-${month}-${day}`;
  const timeStr = `${hour}:${minute}:${second}`;
  return {
    dateStr,
    timeStr,
    timeSeconds: timeStringToSeconds(timeStr),
  };
}

export function evaluateCheckInWindow(
  now: Date,
  settings: TimeWindowSettings
): { allowed: boolean; reason?: string; status: 'present' | 'late' } {
  const { timeSeconds } = getLocalDateTimeParts(now, settings.timezone);
  const openSec = timeStringToSeconds(settings.open_time);
  const closeSec = timeStringToSeconds(settings.close_time);
  const workStartSec = timeStringToSeconds(settings.work_start_time);
  const lateLimitSec = workStartSec + settings.late_tolerance_minutes * 60;
  const tzLabel = getTimezoneShortLabel(settings.timezone);

  if (timeSeconds < openSec) {
    return {
      allowed: false,
      status: 'present',
      reason: `Absen masuk belum dibuka. Jam operasional dimulai pukul ${formatTimeShort(settings.open_time)} ${tzLabel}.`,
    };
  }

  if (timeSeconds > closeSec) {
    return {
      allowed: false,
      status: 'late',
      reason: `Jam absen harian sudah ditutup (batas akhir pukul ${formatTimeShort(settings.close_time)} ${tzLabel}).`,
    };
  }

  return {
    allowed: true,
    status: timeSeconds > lateLimitSec ? 'late' : 'present',
  };
}

export function evaluateCheckOutWindow(
  now: Date,
  checkInAtIso: string,
  settings: TimeWindowSettings
): {
  allowed: boolean;
  reason?: string;
  status: 'on_time' | 'early_leave';
} {
  const { timeSeconds } = getLocalDateTimeParts(now, settings.timezone);
  const checkoutOpenSec = timeStringToSeconds(settings.checkout_open_time);
  const workEndSec = timeStringToSeconds(settings.work_end_time);
  const closeSec = timeStringToSeconds(settings.close_time);
  const tzLabel = getTimezoneShortLabel(settings.timezone);

  if (timeSeconds < checkoutOpenSec) {
    return {
      allowed: false,
      status: 'early_leave',
      reason: `Absen pulang belum dibuka. Absen pulang dapat dilakukan mulai pukul ${formatTimeShort(settings.checkout_open_time)} ${tzLabel}.`,
    };
  }

  if (timeSeconds > closeSec) {
    return {
      allowed: false,
      status: 'on_time',
      reason: `Jam absen harian sudah ditutup pada pukul ${formatTimeShort(settings.close_time)} ${tzLabel}. Hubungi Admin untuk pencatatan manual.`,
    };
  }

  const checkInMs = new Date(checkInAtIso).getTime();
  if (Number.isFinite(checkInMs)) {
    const elapsedMinutes = Math.floor((now.getTime() - checkInMs) / 60_000);
    if (elapsedMinutes < settings.min_checkout_minutes) {
      const remainingMinutes = Math.max(1, settings.min_checkout_minutes - elapsedMinutes);
      return {
        allowed: false,
        status: 'early_leave',
        reason: `Jeda minimal dari absen masuk ke absen pulang adalah ${settings.min_checkout_minutes} menit. Silakan coba lagi dalam ${remainingMinutes} menit.`,
      };
    }
  }

  return {
    allowed: true,
    status: timeSeconds < workEndSec ? 'early_leave' : 'on_time',
  };
}

export function calculateWorkDurationMinutes(
  checkInIso: string | null | undefined,
  checkOutIso: string | null | undefined
): number | null {
  if (!checkInIso || !checkOutIso) return null;
  const startMs = new Date(checkInIso).getTime();
  const endMs = new Date(checkOutIso).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return null;
  }
  return Math.round((endMs - startMs) / 60_000);
}

export function formatWorkDurationId(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes < 0) {
    return '-';
  }
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) {
    return `${mins} menit`;
  }
  if (mins === 0) {
    return `${hours} jam`;
  }
  return `${hours} jam ${mins} menit`;
}

export function formatDateId(dateOrIso: Date | string, timezone: string): string {
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

export function formatShortDateId(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

export function formatTimeId(
  dateOrIso: Date | string | null | undefined,
  timezone: string,
  withZoneLabel = true
): string {
  if (!dateOrIso) return '-';
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  if (Number.isNaN(d.getTime())) return '-';

  const timeFormatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(d)
    .replace('.', ':');

  if (!withZoneLabel) {
    return timeFormatted;
  }

  return `${timeFormatted} ${getTimezoneShortLabel(timezone)}`;
}
