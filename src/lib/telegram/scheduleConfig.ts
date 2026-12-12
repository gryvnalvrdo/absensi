import { getLocalDateTimeParts } from '@/lib/date/timeHelper';

export type TelegramRecipientStatus = 'approved' | 'pending' | 'blocked';
export type TelegramScheduleDays = 'all' | 'mon_fri' | 'mon_sat';
export type TelegramTimezone =
  | 'Asia/Jakarta'
  | 'Asia/Makassar'
  | 'Asia/Jayapura';

export interface TelegramRecipient {
  chatId: string;
  name: string;
  username: string | null;
  chatType: 'private' | 'group' | 'supergroup' | 'channel';
  status: TelegramRecipientStatus;
  lastMessage: string | null;
  lastSeenAt: string;
  addedAt: string;
}

export interface TelegramBotConfig {
  timezone: TelegramTimezone;
  activeDays: TelegramScheduleDays;
  morningEnabled: boolean;
  morningTime: string;
  eveningEnabled: boolean;
  eveningTime: string;
  skipIfNoAttendance: boolean;
  morningTitle: string;
  eveningTitle: string;
  includeYesterdayComparison: boolean;
  customFooterNote: string;
  recipients: TelegramRecipient[];
  dismissedEnvIds: string[];
  lastMorningSentDate: string | null;
  lastEveningSentDate: string | null;
  updatedAt: string;
}

export type TelegramSummaryFilter =
  | 'all'
  | 'morning'
  | 'evening'
  | 'late'
  | 'check_in_only'
  | 'absent';

export interface TelegramInlineKeyboardMarkup {
  inline_keyboard: Array<Array<{ text: string; callback_data: string }>>;
}

export interface TelegramOfficeKeyboardOptions {
  offices: Array<{ index: number; name: string }>;
  selectedIndex: number | null;
}

function formatShortOfficeButtonLabel(name: string): string {
  const stripped = name.replace(/^kantor\s+/i, '').trim();
  return stripped.length > 0 ? stripped : name.trim();
}

export function buildTelegramSummaryKeyboard(
  dateStr: string,
  currentFilter: TelegramSummaryFilter = 'evening',
  returnFilter?: 'morning' | 'evening',
  officeOptions?: TelegramOfficeKeyboardOptions
): TelegramInlineKeyboardMarkup {
  const selectedOfficeIdx =
    officeOptions &&
    officeOptions.selectedIndex !== null &&
    officeOptions.selectedIndex >= 0
      ? officeOptions.selectedIndex
      : null;
  const officeSuffix = selectedOfficeIdx !== null ? `:${selectedOfficeIdx}` : '';

  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  let currentActionKey: string;

  if (currentFilter === 'all') {
    const backTarget = returnFilter === 'morning' ? 'morning' : 'evening';
    const refreshAction = returnFilter === 'morning' ? 'all_m' : 'all';
    currentActionKey = refreshAction;
    rows.push([
      {
        text: 'Ringkas',
        callback_data: `v:${backTarget}:${dateStr}${officeSuffix}`,
      },
      {
        text: 'Refresh',
        callback_data: `v:${refreshAction}:${dateStr}${officeSuffix}`,
      },
    ]);
  } else if (currentFilter === 'morning') {
    currentActionKey = 'morning';
    rows.push([
      {
        text: 'Lihat Semua',
        callback_data: `v:all_m:${dateStr}${officeSuffix}`,
      },
      {
        text: 'Refresh',
        callback_data: `v:morning:${dateStr}${officeSuffix}`,
      },
    ]);
  } else {
    currentActionKey = currentFilter;
    rows.push([
      {
        text: 'Lihat Semua',
        callback_data: `v:all:${dateStr}${officeSuffix}`,
      },
      {
        text: 'Refresh',
        callback_data: `v:${currentFilter}:${dateStr}${officeSuffix}`,
      },
    ]);
  }

  if (officeOptions && officeOptions.offices.length >= 2) {
    const officeButtons: Array<{ text: string; callback_data: string }> = [];
    if (selectedOfficeIdx !== null) {
      officeButtons.push({
        text: 'Semua Kantor',
        callback_data: `v:${currentActionKey}:${dateStr}:all`,
      });
    }
    for (const office of officeOptions.offices) {
      if (selectedOfficeIdx === office.index) continue;
      officeButtons.push({
        text: `📍 ${formatShortOfficeButtonLabel(office.name)}`,
        callback_data: `v:${currentActionKey}:${dateStr}:${office.index}`,
      });
    }

    for (let i = 0; i < officeButtons.length; i += 2) {
      rows.push(officeButtons.slice(i, i + 2));
    }
  }

  return { inline_keyboard: rows };
}

export const DEFAULT_TELEGRAM_CONFIG: TelegramBotConfig = {
  timezone: 'Asia/Makassar',
  activeDays: 'all',
  morningEnabled: true,
  morningTime: '10:00',
  eveningEnabled: true,
  eveningTime: '18:00',
  skipIfNoAttendance: true,
  morningTitle: 'REKAP ABSEN MASUK PAGI',
  eveningTitle: 'REKAP ABSENSI HARIAN',
  includeYesterdayComparison: false,
  customFooterNote: '',
  recipients: [],
  dismissedEnvIds: [],
  lastMorningSentDate: null,
  lastEveningSentDate: null,
  updatedAt: '',
};

export function parseTimeToMinutes(hhmm: string): number | null {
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
  return hours * 60 + mins;
}

export function isScheduleDayActive(
  now: Date,
  timezone: string,
  activeDays: TelegramScheduleDays
): boolean {
  if (activeDays === 'all') {
    return true;
  }
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
  })
    .format(now)
    .toLowerCase();

  if (activeDays === 'mon_fri') {
    return !weekday.startsWith('sat') && !weekday.startsWith('sun');
  }
  if (activeDays === 'mon_sat') {
    return !weekday.startsWith('sun');
  }
  return true;
}

export function evaluateDynamicScheduleDue(
  config: TelegramBotConfig,
  now: Date
): {
  todayStr: string;
  nowMinutes: number;
  sendMorning: boolean;
  sendEvening: boolean;
} {
  const { dateStr: todayStr, timeSeconds } = getLocalDateTimeParts(
    now,
    config.timezone
  );
  const nowMinutes = Math.floor(timeSeconds / 60);

  if (!isScheduleDayActive(now, config.timezone, config.activeDays)) {
    return {
      todayStr,
      nowMinutes,
      sendMorning: false,
      sendEvening: false,
    };
  }

  const morningMins = parseTimeToMinutes(config.morningTime);
  const eveningMins = parseTimeToMinutes(config.eveningTime);

  const sendMorning =
    config.morningEnabled &&
    config.lastMorningSentDate !== todayStr &&
    morningMins !== null &&
    nowMinutes >= morningMins &&
    nowMinutes < morningMins + 90;

  const sendEvening =
    config.eveningEnabled &&
    config.lastEveningSentDate !== todayStr &&
    eveningMins !== null &&
    nowMinutes >= eveningMins &&
    nowMinutes < eveningMins + 90;

  return {
    todayStr,
    nowMinutes,
    sendMorning,
    sendEvening,
  };
}

export type TelegramSlotSkipReason = 'not_due' | 'holiday' | 'no_attendance';

/** Menentukan apakah slot kirim otomatis Telegram boleh dijalankan atau dilewati. */
export function evaluateTelegramSlotGate(params: {
  isDue: boolean;
  isHoliday: boolean;
  skipIfNoAttendance: boolean;
  attendanceCount: number | null;
}): { allow: boolean; reason?: TelegramSlotSkipReason } {
  if (!params.isDue) {
    return { allow: false, reason: 'not_due' };
  }
  if (params.isHoliday) {
    return { allow: false, reason: 'holiday' };
  }
  if (params.skipIfNoAttendance && params.attendanceCount === 0) {
    return { allow: false, reason: 'no_attendance' };
  }
  return { allow: true };
}
