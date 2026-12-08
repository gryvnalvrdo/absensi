import { after } from 'next/server';
import { apiError, apiOk } from '@/lib/apiResponse';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import {
  answerCallbackQuery,
  buildDailyTelegramSummary,
  editTelegramMessage,
  escapeTelegramHtml,
  isValidSecretToken,
  sendTelegramMessage,
  shiftIsoDateString,
  type TelegramSummaryFilter,
} from '@/lib/telegram/bot';
import {
  loadTelegramConfig,
  recordIncomingTelegramChat,
} from '@/lib/telegram/configStore';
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
  callback_query?: {
    id: string;
    from?: {
      first_name?: string;
      last_name?: string;
      username?: string;
    };
    message?: {
      message_id?: number;
      chat?: TelegramChatInfo;
    };
    data?: string;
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
  from?: {
    first_name?: string;
    last_name?: string;
    username?: string;
  }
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

  // 1. Handle Inline Keyboard button taps (callback_query)
  if (update.callback_query) {
    const cq = update.callback_query;
    const msgChat = cq.message?.chat;
    const msgId = cq.message?.message_id;
    const cbData = cq.data ?? '';
    if (!msgChat?.id || !msgId || !cbData.startsWith('v:')) {
      await answerCallbackQuery(cq.id);
      return apiOk({ ignored: true });
    }

    const chatId = String(msgChat.id);
    const [, rawAction, rawDate, rawOffice] = cbData.split(':');
    const targetDate =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
    const officeIndex =
      rawOffice && /^\d+$/.test(rawOffice)
        ? Number.parseInt(rawOffice, 10)
        : null;

    let filter: TelegramSummaryFilter = 'evening';
    let returnFilter: 'morning' | 'evening' | undefined;
    if (rawAction === 'all_m') {
      filter = 'all';
      returnFilter = 'morning';
    } else if (rawAction === 'all') {
      filter = 'all';
      returnFilter = 'evening';
    } else if (
      rawAction === 'morning' ||
      rawAction === 'evening' ||
      rawAction === 'late' ||
      rawAction === 'check_in_only' ||
      rawAction === 'absent'
    ) {
      filter = rawAction;
    }

    try {
      const config = await loadTelegramConfig();
      const recipient = config.recipients.find((r) => r.chatId === chatId);
      if (!recipient || recipient.status !== 'approved') {
        await answerCallbackQuery(cq.id, 'Akses belum disetujui Admin.');
        return apiOk({ authorized: false });
      }

      const summary = await buildDailyTelegramSummary(
        targetDate,
        filter,
        config,
        { returnFilter, officeIndex }
      );
      await Promise.all([
        answerCallbackQuery(cq.id, 'Diperbarui'),
        editTelegramMessage(
          chatId,
          msgId,
          summary.text,
          summary.replyMarkup
        ),
      ]);
      return apiOk({ callbackHandled: true });
    } catch (err) {
      console.error('Telegram callback_query error:', err);
      await answerCallbackQuery(cq.id, 'Gagal memuat data.');
      return apiOk({ callbackHandled: false });
    }
  }

  // 2. Handle regular text & slash commands
  const chat = update.message?.chat;
  const chatIdRaw = chat?.id;
  const textRaw = update.message?.text?.trim();
  if (chatIdRaw === undefined || !textRaw || !chat) {
    return apiOk({ ignored: true });
  }

  const chatId = String(chatIdRaw);
  const parts = textRaw.split(/\s+/);
  const command = parts[0]?.split('@')[0]?.toLowerCase() ?? '';
  const argDate =
    parts[1] && /^\d{4}-\d{2}-\d{2}$/.test(parts[1]) ? parts[1] : undefined;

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
      const summary = await buildDailyTelegramSummary(argDate, 'all', config);
      await sendTelegramMessage(chatId, summary.text, {
        replyMarkup: summary.replyMarkup,
      });
    } else if (command === '/pagi' || command === '/masuk') {
      const summary = await buildDailyTelegramSummary(
        argDate,
        'morning',
        config
      );
      await sendTelegramMessage(chatId, summary.text, {
        replyMarkup: summary.replyMarkup,
      });
    } else if (command === '/kemarin') {
      const todayStr = getLocalDateTimeParts(
        new Date(),
        config.timezone
      ).dateStr;
      const yesterdayStr = shiftIsoDateString(todayStr, -1);
      const summary = await buildDailyTelegramSummary(
        yesterdayStr,
        'evening',
        config
      );
      await sendTelegramMessage(chatId, summary.text, {
        replyMarkup: summary.replyMarkup,
      });
    } else if (command === '/terlambat' || command === '/telat') {
      const summary = await buildDailyTelegramSummary(argDate, 'late', config);
      await sendTelegramMessage(chatId, summary.text, {
        replyMarkup: summary.replyMarkup,
      });
    } else if (command === '/belum_pulang') {
      const summary = await buildDailyTelegramSummary(
        argDate,
        'check_in_only',
        config
      );
      await sendTelegramMessage(chatId, summary.text, {
        replyMarkup: summary.replyMarkup,
      });
    } else if (command === '/belum_absen') {
      const summary = await buildDailyTelegramSummary(argDate, 'absent', config);
      await sendTelegramMessage(chatId, summary.text, {
        replyMarkup: summary.replyMarkup,
      });
    } else {
      await sendTelegramMessage(
        chatId,
        [
          '<b>Bot Rekap Absensi HR</b>',
          '',
          '/rekap — Rekap lengkap hari ini',
          '/pagi — Terlambat &amp; belum absen pagi',
          '/terlambat — Daftar karyawan terlambat',
          '/belum_pulang — Anggota yang belum pulang',
          '/belum_absen — Anggota yang belum absen',
          '/kemarin — Ringkasan hari kemarin',
          '/id — Cek Chat ID Telegram',
          '',
          '<i>Tip: Tambahkan tanggal setelah perintah, misalnya /rekap 2026-12-03</i>',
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
