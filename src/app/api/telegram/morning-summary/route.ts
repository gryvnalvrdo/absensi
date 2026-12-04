import { apiError, apiOk } from '@/lib/apiResponse';
import {
  buildDailyTelegramSummary,
  getAllowedTelegramChatIds,
  isTelegramConfigured,
  isValidSecretToken,
  sendTelegramMessage,
} from '@/lib/telegram/bot';

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}

async function handleMorningSummary(request: Request) {
  const providedSecret = extractBearerToken(request);
  if (!isValidSecretToken(providedSecret, process.env.CRON_SECRET)) {
    return apiError('Akses ditolak. Token jadwal tidak valid.', 401);
  }

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('mode') === 'data' ? 'data' : 'send';
  const rawDate = searchParams.get('date');
  const dateParam =
    rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;

  if (mode === 'data') {
    try {
      const summary = await buildDailyTelegramSummary(dateParam, 'morning');
      return apiOk({
        date: summary.date,
        stats: summary.stats,
        messageHtml: summary.text,
      });
    } catch (err) {
      console.error('Telegram morning-summary (data mode) error:', err);
      return apiError('Gagal menyiapkan ringkasan absen masuk pagi.', 500);
    }
  }

  const config = isTelegramConfigured();
  if (!config.configured) {
    return apiError(
      `Konfigurasi Telegram belum lengkap (${config.missing.join(', ')}).`,
      503
    );
  }

  try {
    const summary = await buildDailyTelegramSummary(dateParam, 'morning');
    const chatIds = getAllowedTelegramChatIds();
    const results = await Promise.all(
      chatIds.map((chatId) => sendTelegramMessage(chatId, summary.text))
    );

    const failed = results.filter((r) => !r.ok);
    if (failed.length === results.length) {
      return apiError(
        failed[0]?.error ?? 'Gagal mengirim ringkasan pagi ke Telegram.',
        502
      );
    }

    return apiOk({
      date: summary.date,
      sentCount: results.filter((r) => r.ok).length,
      failedCount: failed.length,
    });
  } catch (err) {
    console.error('Telegram morning-summary error:', err);
    return apiError('Terjadi kesalahan saat mengirim ringkasan pagi.', 500);
  }
}

export async function GET(request: Request) {
  return handleMorningSummary(request);
}

export async function POST(request: Request) {
  return handleMorningSummary(request);
}
