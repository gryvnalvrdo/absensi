import 'server-only';
import { isMissingConfigObject } from '@/lib/notifications/storageObject';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  DEFAULT_TELEGRAM_CONFIG,
  parseTimeToMinutes,
  type TelegramBotConfig,
  type TelegramRecipient,
} from '@/lib/telegram/scheduleConfig';

const CONFIG_BUCKET = 'app-config';
const CONFIG_PATH = 'telegram-config.json';
const TELEGRAM_CACHE_TTL_MS = 30_000;

let cachedTelegramConfig: {
  value: TelegramBotConfig;
  expiresAt: number;
} | null = null;
let inFlightTelegramConfig: Promise<TelegramBotConfig> | null = null;

export function invalidateTelegramConfigCache(): void {
  cachedTelegramConfig = null;
}

function parseEnvChatIds(): string[] {
  const raw = process.env.TELEGRAM_HR_CHAT_ID ?? '';
  return raw
    .split(/[\s,]+/)
    .map((id) => id.trim())
    .filter((id) => /^-?\d+$/.test(id));
}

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
    console.warn('[telegram-config] createBucket warning:', error.message);
  }
}

function normalizeConfig(
  raw: Partial<TelegramBotConfig> | null
): TelegramBotConfig {
  const timezone =
    raw?.timezone === 'Asia/Jakarta' ||
    raw?.timezone === 'Asia/Makassar' ||
    raw?.timezone === 'Asia/Jayapura'
      ? raw.timezone
      : DEFAULT_TELEGRAM_CONFIG.timezone;

  const activeDays =
    raw?.activeDays === 'all' ||
    raw?.activeDays === 'mon_fri' ||
    raw?.activeDays === 'mon_sat'
      ? raw.activeDays
      : DEFAULT_TELEGRAM_CONFIG.activeDays;

  const morningTime =
    raw?.morningTime && parseTimeToMinutes(raw.morningTime) !== null
      ? raw.morningTime
      : DEFAULT_TELEGRAM_CONFIG.morningTime;

  const eveningTime =
    raw?.eveningTime && parseTimeToMinutes(raw.eveningTime) !== null
      ? raw.eveningTime
      : DEFAULT_TELEGRAM_CONFIG.eveningTime;

  const recipients = Array.isArray(raw?.recipients)
    ? raw.recipients.filter(
        (r): r is TelegramRecipient =>
          Boolean(r) &&
          typeof r.chatId === 'string' &&
          /^-?\d+$/.test(r.chatId)
      )
    : [];

  const dismissedEnvIds = Array.isArray(raw?.dismissedEnvIds)
    ? raw.dismissedEnvIds.filter((id): id is string => typeof id === 'string')
    : [];

  return {
    timezone,
    activeDays,
    morningEnabled:
      typeof raw?.morningEnabled === 'boolean'
        ? raw.morningEnabled
        : DEFAULT_TELEGRAM_CONFIG.morningEnabled,
    morningTime,
    eveningEnabled:
      typeof raw?.eveningEnabled === 'boolean'
        ? raw.eveningEnabled
        : DEFAULT_TELEGRAM_CONFIG.eveningEnabled,
    eveningTime,
    skipIfNoAttendance:
      typeof raw?.skipIfNoAttendance === 'boolean'
        ? raw.skipIfNoAttendance
        : DEFAULT_TELEGRAM_CONFIG.skipIfNoAttendance,
    morningTitle:
      typeof raw?.morningTitle === 'string' && raw.morningTitle.trim()
        ? raw.morningTitle.trim().slice(0, 80)
        : DEFAULT_TELEGRAM_CONFIG.morningTitle,
    eveningTitle:
      typeof raw?.eveningTitle === 'string' && raw.eveningTitle.trim()
        ? raw.eveningTitle.trim().slice(0, 80)
        : DEFAULT_TELEGRAM_CONFIG.eveningTitle,
    includeYesterdayComparison: false,
    customFooterNote:
      typeof raw?.customFooterNote === 'string'
        ? raw.customFooterNote.trim().slice(0, 300)
        : DEFAULT_TELEGRAM_CONFIG.customFooterNote,
    recipients,
    dismissedEnvIds,
    lastMorningSentDate:
      typeof raw?.lastMorningSentDate === 'string'
        ? raw.lastMorningSentDate
        : null,
    lastEveningSentDate:
      typeof raw?.lastEveningSentDate === 'string'
        ? raw.lastEveningSentDate
        : null,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

export async function loadTelegramConfig(options?: {
  bypassCache?: boolean;
}): Promise<TelegramBotConfig> {
  const bypassCache = options?.bypassCache ?? false;
  if (
    !bypassCache &&
    cachedTelegramConfig &&
    cachedTelegramConfig.expiresAt > Date.now()
  ) {
    return structuredClone(cachedTelegramConfig.value);
  }

  if (!bypassCache && inFlightTelegramConfig) {
    return structuredClone(await inFlightTelegramConfig);
  }

  const run = async (): Promise<TelegramBotConfig> => {
    const adminClient = createAdminSupabaseClient();
    let parsed: Partial<TelegramBotConfig> | null = null;

    const { data, error } = await adminClient.storage.from(CONFIG_BUCKET).download(CONFIG_PATH);
    if (!isMissingConfigObject(error, true)) {
      if (error || !data) throw new Error('Gagal membaca konfigurasi Telegram.');
      parsed = JSON.parse(await data.text());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Konfigurasi Telegram tidak valid.');
      }
    }

    const config = normalizeConfig(parsed);
    const dismissedSet = new Set(config.dismissedEnvIds);
    const existingMap = new Map(config.recipients.map((r) => [r.chatId, r]));
    const nowIso = new Date().toISOString();

    for (const envId of parseEnvChatIds()) {
      if (!existingMap.has(envId) && !dismissedSet.has(envId)) {
        config.recipients.push({
          chatId: envId,
          name: 'HR Terdaftar',
          username: null,
          chatType: envId.startsWith('-') ? 'group' : 'private',
          status: 'approved',
          lastMessage: null,
          lastSeenAt: nowIso,
          addedAt: nowIso,
        });
      }
    }

    cachedTelegramConfig = {
      value: config,
      expiresAt: Date.now() + TELEGRAM_CACHE_TTL_MS,
    };
    return config;
  };

  if (bypassCache) {
    return structuredClone(await run());
  }

  inFlightTelegramConfig = run().finally(() => {
    inFlightTelegramConfig = null;
  });

  return structuredClone(await inFlightTelegramConfig);
}

export async function saveTelegramConfig(
  config: TelegramBotConfig
): Promise<TelegramBotConfig> {
  const adminClient = createAdminSupabaseClient();
  await ensureConfigBucket(adminClient);

  const next: TelegramBotConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };

  const payloadBuffer = Buffer.from(JSON.stringify(next, null, 2), 'utf8');
  const { error } = await adminClient.storage
    .from(CONFIG_BUCKET)
    .upload(CONFIG_PATH, payloadBuffer, {
      upsert: true,
      contentType: 'application/json',
      cacheControl: '0',
    });

  if (error) {
    throw new Error(`Gagal menyimpan konfigurasi Telegram: ${error.message}`);
  }

  cachedTelegramConfig = {
    value: structuredClone(next),
    expiresAt: Date.now() + TELEGRAM_CACHE_TTL_MS,
  };

  return structuredClone(next);
}

export async function recordIncomingTelegramChat(incoming: {
  chatId: string;
  name: string;
  username: string | null;
  chatType: TelegramRecipient['chatType'];
  text: string;
}): Promise<{ config: TelegramBotConfig; recipient: TelegramRecipient }> {
  const config = await loadTelegramConfig({ bypassCache: true });
  const nowIso = new Date().toISOString();
  const envIds = new Set(parseEnvChatIds());
  const dismissedSet = new Set(config.dismissedEnvIds);

  const existingIndex = config.recipients.findIndex(
    (r) => r.chatId === incoming.chatId
  );

  let targetRecipient: TelegramRecipient;
  const cleanName = incoming.name.trim() || `Pengguna ${incoming.chatId}`;
  const cleanMsg = incoming.text.trim().slice(0, 120);

  if (existingIndex >= 0) {
    const prev = config.recipients[existingIndex]!;
    const shouldKeepCustomName =
      prev.name !== 'HR Terdaftar' && !prev.name.startsWith('Pengguna ');
    targetRecipient = {
      ...prev,
      name: shouldKeepCustomName ? prev.name : cleanName,
      username: incoming.username ?? prev.username,
      chatType: incoming.chatType,
      lastMessage: cleanMsg,
      lastSeenAt: nowIso,
    };
    config.recipients[existingIndex] = targetRecipient;
  } else {
    const initialStatus =
      envIds.has(incoming.chatId) && !dismissedSet.has(incoming.chatId)
        ? 'approved'
        : 'pending';
    targetRecipient = {
      chatId: incoming.chatId,
      name: cleanName,
      username: incoming.username,
      chatType: incoming.chatType,
      status: initialStatus,
      lastMessage: cleanMsg,
      lastSeenAt: nowIso,
      addedAt: nowIso,
    };
    config.recipients.unshift(targetRecipient);
  }

  const saved = await saveTelegramConfig(config);
  return { config: saved, recipient: targetRecipient };
}

export function getApprovedRecipientChatIds(
  config: TelegramBotConfig
): string[] {
  return config.recipients
    .filter((r) => r.status === 'approved')
    .map((r) => r.chatId);
}
