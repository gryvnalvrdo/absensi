import { after } from 'next/server';
import { apiError, apiOk } from '@/lib/apiResponse';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import {
  buildDailyTelegramSummary,
  escapeTelegramHtml,
  isValidSecretToken,
  sendTelegramMessage,
  shiftIsoDateString,
} from '@/lib/telegram/bot';
import { recordIncomingTelegramChat } from '@/lib/telegram/configStore';
import type { TelegramRecipient } from '@/lib/telegram/scheduleConfig';

interface TelegramChatInfo {
  id?: number | string;
  type?: string;
  title?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramUpdate {
  message?: {
    chat?: TelegramChatInfo;
    from?: {
      first_name?: string;
      last_name?: string;
      username?: string;
    };
    text?: string;
  };
}

function normalizeChatType(
  rawType?: string
): TelegramRecipient['chatType'] {
  if (
    rawType === 'group' ||
    rawType === 'supergroup' ||
    rawType === 'channel'
  ) {
    return rawType;
  }
  return 'private';
}

function resolveSenderDisplayName(
  chat: TelegramChatInfo,
  from?: TelegramUpdate['message'] extends infer M
    ? M extends { from?: infer F }
      ? F
      : never
    : never
): string {
  if (chat.title && chat.title.trim()) {
    return chat.title.trim();
  }
  const chatFullName = [chat.first_name, chat.last_name]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (chatFullName) return chatFullName;

  const fromFullName = [from?.first_name, from?.last_name]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (fromFullName) return fromFullName;

  return chat.username ?? from?.username ?? 'Pengguna Telegram';
}

export async function POST(request: Request) {
  const secretHeader = request.headers.get('x-telegram-bot-api-secret-token');
  if (
    !isValidSecretToken(secretHeader, process.env.TELEGRAM_WEBHOOK_SECRET)
  ) {
    return apiError('Webhook secret tidak valid.', 401);
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return apiError('Payload webhook tidak valid.', 400);
  }

  const chat = update.message?.chat;
  const chatIdRaw = chat?.id;
  const textRaw = update.message?.text?.trim();
  if (chatIdRaw === undefined || !textRaw || !chat) {
    return apiOk({ ignored: true });
  }

  const chatId = String(chatIdRaw);
  const command = textRaw.split(/\s+/)[0]?.split('@')[0]?.toLowerCase() ?? '';

  try {
    const { config, recipient } = await recordIncomingTelegramChat({
      chatId,
      name: resolveSenderDisplayName(chat, update.message?.from),
      username: chat.username ?? update.message?.from?.username ?? null,
      chatType: normalizeChatType(chat.type),
      text: textRaw,
    });

    after(() => broadcastAttendanceChange({ date: '', source: 'telegram' }));

    if (command === '/id') {
      const statusText =
        recipient.status === 'approved'
          ? 'Status: <b>Sudah Aktif</b>'
          : recipient.status === 'blocked'
            ? 'Status: <b>Dinonaktifkan</b>'
            : 'Status: <b>Menunggu Persetujuan</b> di Panel Admin → Bot Telegram';
      await sendTelegramMessage(
        chatId,
        `Chat ID Telegram Anda: <code>${escapeTelegramHtml(chatId)}</code>\n${statusText}`
      );
      return apiOk({ handled: '/id', status: recipient.status });
    }

    if (recipient.status === 'pending') {
      await sendTelegramMessage(
        chatId,
        `Permintaan akses Anda telah tercatat di Panel Admin.\n\nChat ID: <code>${escapeTelegramHtml(chatId)}</code>\nSilakan tunggu Admin menekan <b>Setujui</b> di menu Bot Telegram.`
      );
      return apiOk({ authorized: false, status: 'pending' });
    }

    if (recipient.status === 'blocked') {
      await sendTelegramMessage(
        chatId,
        'Akses bot ini sedang dinonaktifkan oleh Admin.'
      );
      return apiOk({ authorized: false, status: 'blocked' });
    }

    if (command === '/rekap' || command === '/hari_ini') {
      const summary = await buildDailyTelegramSummary(undefined, 'all', config);
      await sendTelegramMessage(chatId, summary.text);
    } else if (command === '/pagi' || command === '/masuk') {
      const summary = await buildDailyTelegramSummary(
        undefined,
        'morning',
        config
      );
      await sendTelegramMessage(chatId, summary.text);
    } else if (command === '/kemarin') {
      const todayStr = getLocalDateTimeParts(
        new Date(),
        config.timezone
      ).dateStr;
      const yesterdayStr = shiftIsoDateString(todayStr, -1);
      const summary = await buildDailyTelegramSummary(
        yesterdayStr,
        'all',
        config
      );
      await sendTelegramMessage(chatId, summary.text);
    } else if (command === '/belum_pulang') {
      const summary = await buildDailyTelegramSummary(
        undefined,
        'check_in_only',
        config
      );
      await sendTelegramMessage(chatId, summary.text);
    } else if (command === '/belum_absen') {
      const summary = await buildDailyTelegramSummary(
        undefined,
        'absent',
        config
      );
      await sendTelegramMessage(chatId, summary.text);
    } else {
      await sendTelegramMessage(
        chatId,
        [
          '<b>Bot Rekap Absensi HR</b>',
          '',
          '/rekap — Rekap lengkap hari ini + vs kemarin',
          '/pagi — Rekap absen masuk pagi + vs kemarin',
          '/kemarin — Rekap lengkap hari kemarin',
          '/belum_pulang — Daftar yang belum absen pulang',
          '/belum_absen — Daftar yang belum absen hari ini',
          '/id — Cek Chat ID Telegram',
        ].join('\n')
      );
    }

    return apiOk({ ok: true });
  } catch (err) {
    console.error('POST /api/telegram/webhook error:', err);
    await sendTelegramMessage(
      chatId,
      'Terjadi kendala saat mengambil data absensi dari server.'
    );
    return apiOk({ ok: false });
  }
}
