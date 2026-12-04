import { apiError, apiOk } from '@/lib/apiResponse';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import {
  buildDailyTelegramSummary,
  escapeTelegramHtml,
  getAllowedTelegramChatIds,
  isValidSecretToken,
  sendTelegramMessage,
  shiftIsoDateString,
} from '@/lib/telegram/bot';

interface TelegramUpdate {
  message?: {
    chat?: {
      id?: number | string;
    };
    text?: string;
  };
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

  const chatIdRaw = update.message?.chat?.id;
  const textRaw = update.message?.text?.trim();
  if (chatIdRaw === undefined || !textRaw) {
    return apiOk({ ignored: true });
  }

  const chatId = String(chatIdRaw);
  const command = textRaw.split(/\s+/)[0]?.split('@')[0]?.toLowerCase() ?? '';

  if (command === '/id') {
    await sendTelegramMessage(
      chatId,
      `Chat ID Telegram Anda: <code>${escapeTelegramHtml(chatId)}</code>`
    );
    return apiOk({ handled: '/id' });
  }

  const allowedChatIds = getAllowedTelegramChatIds();
  if (!allowedChatIds.includes(chatId)) {
    await sendTelegramMessage(
      chatId,
      'Akses ditolak. Bot ini hanya melayani akun/grup HR yang terdaftar.'
    );
    return apiOk({ authorized: false });
  }

  try {
    if (command === '/rekap' || command === '/hari_ini') {
      const summary = await buildDailyTelegramSummary(undefined, 'all');
      await sendTelegramMessage(chatId, summary.text);
    } else if (command === '/pagi' || command === '/masuk') {
      const summary = await buildDailyTelegramSummary(undefined, 'morning');
      await sendTelegramMessage(chatId, summary.text);
    } else if (command === '/kemarin') {
      const settings = await fetchAppSettings();
      const tz = normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
      const todayStr = getLocalDateTimeParts(new Date(), tz).dateStr;
      const yesterdayStr = shiftIsoDateString(todayStr, -1);
      const summary = await buildDailyTelegramSummary(yesterdayStr, 'all');
      await sendTelegramMessage(chatId, summary.text);
    } else if (command === '/belum_pulang') {
      const summary = await buildDailyTelegramSummary(
        undefined,
        'check_in_only'
      );
      await sendTelegramMessage(chatId, summary.text);
    } else if (command === '/belum_absen') {
      const summary = await buildDailyTelegramSummary(undefined, 'absent');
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
