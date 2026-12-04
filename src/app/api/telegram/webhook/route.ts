import { apiError, apiOk } from '@/lib/apiResponse';
import {
  buildDailyTelegramSummary,
  escapeTelegramHtml,
  getAllowedTelegramChatIds,
  isValidSecretToken,
  sendTelegramMessage,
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
      `Chat ID Telegram Anda adalah: <code>${escapeTelegramHtml(chatId)}</code>\nTambahkan ID ini ke environment variable <code>TELEGRAM_HR_CHAT_ID</code>.`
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
          'Perintah yang tersedia:',
          '/rekap — Ringkasan lengkap kehadiran hari ini',
          '/belum_pulang — Daftar anggota yang baru absen masuk',
          '/belum_absen — Daftar anggota yang belum absen',
          '/id — Tampilkan Chat ID Telegram ini',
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
