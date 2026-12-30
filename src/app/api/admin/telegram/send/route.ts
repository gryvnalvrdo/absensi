import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import {
  buildDailyTelegramSummary,
  isTelegramConfigured,
  sendTelegramMessage,
} from '@/lib/telegram/bot';
import {
  getApprovedRecipientChatIds,
  loadTelegramConfig,
} from '@/lib/telegram/configStore';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const TELEGRAM_SEND_RATE_WINDOW_MS = 5 * 60_000;
const TELEGRAM_SEND_RATE_MAX = 10;

const sendBodySchema = z.object({
  type: z
    .enum(['all', 'morning', 'evening', 'late', 'check_in_only', 'absent'])
    .default('evening'),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD.')
    .optional(),
  chatId: z
    .string()
    .trim()
    .regex(/^-?\d+$/, 'Chat ID tidak valid.')
    .optional(),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  const auth = await requireAdmin({ strict: true });
  if (!auth.authorized) {
    return auth.response;
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(
    `admin_tg_send:${auth.session.user.id}:${ip}`,
    TELEGRAM_SEND_RATE_MAX,
    TELEGRAM_SEND_RATE_WINDOW_MS
  );
  if (!rate.allowed) {
    return apiError(
      'Terlalu banyak pengiriman manual ke Telegram. Tunggu beberapa menit lalu coba lagi.',
      429,
      { ...NO_STORE, 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = sendBodySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Permintaan pengiriman tidak valid.',
      400,
      NO_STORE
    );
  }

  try {
    if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) {
      return apiError(
        'Bot Telegram belum siap (TELEGRAM_BOT_TOKEN).',
        503,
        NO_STORE
      );
    }

    const config = await loadTelegramConfig();
    const check = isTelegramConfigured(config);
    if (!check.configured && !parsed.data.chatId) {
      return apiError(
        `Bot Telegram belum siap (${check.missing.join(', ')}).`,
        503,
        NO_STORE
      );
    }

    const targets = parsed.data.chatId
      ? [parsed.data.chatId]
      : getApprovedRecipientChatIds(config);

    if (targets.length === 0) {
      return apiError(
        'Belum ada penerima Telegram yang disetujui untuk menerima laporan.',
        400,
        NO_STORE
      );
    }

    const summary = await buildDailyTelegramSummary(
      parsed.data.date,
      parsed.data.type,
      config
    );

    const results = await Promise.all(
      targets.map((chatId) =>
        sendTelegramMessage(chatId, summary.text, {
          replyMarkup: summary.replyMarkup,
        })
      )
    );

    const sentCount = results.filter((r) => r.ok).length;
    if (sentCount === 0) {
      return apiError(
        results[0]?.error ?? 'Gagal mengirim pesan ke Telegram HR.',
        502,
        NO_STORE
      );
    }

    return apiOk(
      {
        date: summary.date,
        type: parsed.data.type,
        sentCount,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    console.error('POST /api/admin/telegram/send error:', err);
    return apiError(
      'Gagal memproses pengiriman ringkasan Telegram.',
      500,
      NO_STORE
    );
  }
}
