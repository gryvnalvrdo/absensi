import { apiError, apiOk } from '@/lib/apiResponse';
import {
  buildDailyTelegramSummary,
  cleanupOldAttendancePhotos,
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

async function handleScheduledSummary(request: Request) {
  const providedSecret = extractBearerToken(request);
  if (!isValidSecretToken(providedSecret, process.env.CRON_SECRET)) {
    return apiError('Akses ditolak. Token jadwal tidak valid.', 401);
  }

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('mode') === 'data' ? 'data' : 'send';
  const rawDate = searchParams.get('date');
  const dateParam =
    rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;

  const rawFilter = searchParams.get('filter');
  const filterParam =
    rawFilter === 'morning' ||
    rawFilter === 'check_in_only' ||
    rawFilter === 'absent'
      ? rawFilter
      : 'all';

  if (mode === 'data') {
    try {
      const shouldCleanup = filterParam === 'all' && !dateParam;
      const [summary, cleanup] = await Promise.all([
        buildDailyTelegramSummary(dateParam, filterParam),
        shouldCleanup
          ? cleanupOldAttendancePhotos(90)
          : Promise.resolve({ deletedPhotos: 0 }),
      ]);

      return apiOk({
        date: summary.date,
        stats: summary.stats,
        messageHtml: summary.text,
        cleanup,
      });
    } catch (err) {
      console.error('Telegram daily-summary (data mode) error:', err);
      return apiError('Gagal menyiapkan data ringkasan harian.', 500);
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
    const [summary, cleanup] = await Promise.all([
      buildDailyTelegramSummary(dateParam, filterParam),
      cleanupOldAttendancePhotos(90),
    ]);

    const chatIds = getAllowedTelegramChatIds();
    const results = await Promise.all(
      chatIds.map((chatId) => sendTelegramMessage(chatId, summary.text))
    );

    const failed = results.filter((r) => !r.ok);
    if (failed.length === results.length) {
      return apiError(
        failed[0]?.error ?? 'Gagal mengirim ringkasan ke Telegram.',
        502
      );
    }

    return apiOk({
      date: summary.date,
      sentCount: results.filter((r) => r.ok).length,
      failedCount: failed.length,
      cleanup,
    });
  } catch (err) {
    console.error('Telegram daily-summary error:', err);
    return apiError('Terjadi kesalahan saat mengirim ringkasan harian.', 500);
  }
}

export async function GET(request: Request) {
  return handleScheduledSummary(request);
}

export async function POST(request: Request) {
  return handleScheduledSummary(request);
}
