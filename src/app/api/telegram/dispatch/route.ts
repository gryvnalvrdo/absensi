import { apiError, apiOk } from '@/lib/apiResponse';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import {
  buildDailyTelegramSummary,
  cleanupOldAttendancePhotos,
  isTelegramConfigured,
  isValidSecretToken,
  sendTelegramMessage,
} from '@/lib/telegram/bot';
import {
  getApprovedRecipientChatIds,
  loadTelegramConfig,
  saveTelegramConfig,
} from '@/lib/telegram/configStore';
import { evaluateDynamicScheduleDue } from '@/lib/telegram/scheduleConfig';

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}

async function handleDispatch(request: Request) {
  const providedSecret = extractBearerToken(request);
  if (!isValidSecretToken(providedSecret, process.env.CRON_SECRET)) {
    return apiError('Akses ditolak. Token jadwal tidak valid.', 401);
  }

  try {
    const [config, policy] = await Promise.all([
      loadTelegramConfig(),
      loadAttendancePolicy(),
    ]);
    const check = isTelegramConfigured(config);
    if (!check.configured) {
      return apiOk({
        skipped: true,
        reason: `Konfigurasi belum lengkap (${check.missing.join(', ')})`,
      });
    }

    const recipients = getApprovedRecipientChatIds(config);
    if (recipients.length === 0) {
      return apiOk({
        skipped: true,
        reason: 'Belum ada penerima Telegram yang disetujui.',
      });
    }

    const due = evaluateDynamicScheduleDue(config, new Date());
    if (!due.sendMorning && !due.sendEvening) {
      return apiOk({
        skipped: true,
        date: due.todayStr,
        nowMinutes: due.nowMinutes,
      });
    }

    let morningSent = 0;
    let eveningSent = 0;
    let configDirty = false;

    if (due.sendMorning) {
      const morningSummary = await buildDailyTelegramSummary(
        due.todayStr,
        'morning',
        config
      );
      const results = await Promise.all(
        recipients.map((chatId) =>
          sendTelegramMessage(chatId, morningSummary.text, {
            replyMarkup: morningSummary.replyMarkup,
          })
        )
      );
      const okCount = results.filter((r) => r.ok).length;
      if (okCount > 0) {
        config.lastMorningSentDate = due.todayStr;
        morningSent = okCount;
        configDirty = true;
      }
    }

    let cleanup = { scannedLogs: 0, removedFiles: 0 };
    if (due.sendEvening) {
      const [eveningSummary, cleanupRes] = await Promise.all([
        buildDailyTelegramSummary(due.todayStr, 'all', config),
        cleanupOldAttendancePhotos(policy.photoRetentionDays),
      ]);
      cleanup = cleanupRes;
      const results = await Promise.all(
        recipients.map((chatId) =>
          sendTelegramMessage(chatId, eveningSummary.text, {
            replyMarkup: eveningSummary.replyMarkup,
          })
        )
      );
      const okCount = results.filter((r) => r.ok).length;
      if (okCount > 0) {
        config.lastEveningSentDate = due.todayStr;
        eveningSent = okCount;
        configDirty = true;
      }
    }

    if (configDirty) {
      await saveTelegramConfig(config);
    }

    return apiOk({
      date: due.todayStr,
      morningSent,
      eveningSent,
      cleanup,
    });
  } catch (err) {
    console.error('Telegram dispatch error:', err);
    return apiError('Terjadi kesalahan saat menjalankan jadwal Telegram.', 500);
  }
}

export async function GET(request: Request) {
  return handleDispatch(request);
}

export async function POST(request: Request) {
  return handleDispatch(request);
}
