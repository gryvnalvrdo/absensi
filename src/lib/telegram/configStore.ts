import 'server-only';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  ConfigVersionConflictError,
  readConfigDocument,
  saveConfigDocument,
} from '@/lib/supabase/configDocumentStore';
import {
  DEFAULT_TELEGRAM_CONFIG,
  parseTimeToMinutes,
  type TelegramBotConfig,
  type TelegramRecipient,
} from '@/lib/telegram/scheduleConfig';

const TELEGRAM_DOC_KEY = 'telegram-config';
const CONFIG_PATH = 'telegram-config.json';
const TELEGRAM_CACHE_TTL_MS = 30_000;

interface CachedTelegramState {
  value: TelegramBotConfig;
  version: number | null;
  expiresAt: number;
}

let cachedTelegramConfig: CachedTelegramState | null = null;
let inFlightTelegramConfig: Promise<{
  config: TelegramBotConfig;
  version: number | null;
}> | null = null;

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

export async function loadTelegramConfigWithVersion(options?: {
  bypassCache?: boolean;
}): Promise<{ config: TelegramBotConfig; version: number | null }> {
  const bypassCache = options?.bypassCache ?? false;
  if (
    !bypassCache &&
    cachedTelegramConfig &&
    cachedTelegramConfig.expiresAt > Date.now()
  ) {
    return {
      config: structuredClone(cachedTelegramConfig.value),
      version: cachedTelegramConfig.version,
    };
  }

  if (!bypassCache && inFlightTelegramConfig) {
    const res = await inFlightTelegramConfig;
    return {
      config: structuredClone(res.config),
      version: res.version,
    };
  }

  const run = async (): Promise<{
    config: TelegramBotConfig;
    version: number | null;
  }> => {
    const adminClient = createAdminSupabaseClient();
    const doc = await readConfigDocument<TelegramBotConfig>(adminClient, {
      key: TELEGRAM_DOC_KEY,
      legacyStoragePath: CONFIG_PATH,
      strictRead: true,
      logTag: 'telegram-config',
    });

    const config = normalizeConfig(doc.data);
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
      version: doc.version,
      expiresAt: Date.now() + TELEGRAM_CACHE_TTL_MS,
    };
    return { config, version: doc.version };
  };

  if (bypassCache) {
    const res = await run();
    return {
      config: structuredClone(res.config),
      version: res.version,
    };
  }

  inFlightTelegramConfig = run().finally(() => {
    inFlightTelegramConfig = null;
  });

  const res = await inFlightTelegramConfig;
  return {
    config: structuredClone(res.config),
    version: res.version,
  };
}

export async function loadTelegramConfig(options?: {
  bypassCache?: boolean;
}): Promise<TelegramBotConfig> {
  const { config } = await loadTelegramConfigWithVersion(options);
  return config;
}

export async function saveTelegramConfig(
  config: TelegramBotConfig,
  options?: { expectedVersion?: number | null }
): Promise<TelegramBotConfig> {
  const adminClient = createAdminSupabaseClient();

  const next: TelegramBotConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };

  const savedMeta = await saveConfigDocument(adminClient, {
    key: TELEGRAM_DOC_KEY,
    legacyStoragePath: CONFIG_PATH,
    data: next,
    expectedVersion: options?.expectedVersion ?? null,
    logTag: 'telegram-config',
  });

  cachedTelegramConfig = {
    value: structuredClone(next),
    version: savedMeta.version,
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
  const nowIso = new Date().toISOString();
  const envIds = new Set(parseEnvChatIds());
  const cleanName = incoming.name.trim() || `Pengguna ${incoming.chatId}`;
  const cleanMsg = incoming.text.trim().slice(0, 120);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { config, version } = await loadTelegramConfigWithVersion({
      bypassCache: true,
    });
    const dismissedSet = new Set(config.dismissedEnvIds);
    const existingIndex = config.recipients.findIndex(
      (r) => r.chatId === incoming.chatId
    );

    let targetRecipient: TelegramRecipient;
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

    try {
      const saved = await saveTelegramConfig(config, {
        expectedVersion: version,
      });
      return { config: saved, recipient: targetRecipient };
    } catch (err) {
      if (err instanceof ConfigVersionConflictError && attempt === 0) {
        continue;
      }
      throw err;
    }
  }

  throw new ConfigVersionConflictError();
}

export function getApprovedRecipientChatIds(
  config: TelegramBotConfig
): string[] {
  return config.recipients
    .filter((r) => r.status === 'approved')
    .map((r) => r.chatId);
}
