import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import {
  buildDailyTelegramSummary,
  isTelegramConfigured,
  sendTelegramMessage,
} from '@/lib/telegram/bot';
import {
  getApprovedRecipientChatIds,
  loadTelegramConfig,
} from '@/lib/telegram/configStore';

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
      403
    );
  }

  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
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
      400
    );
  }

  try {
    if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) {
      return apiError(
        'Bot Telegram belum siap (TELEGRAM_BOT_TOKEN).',
        503
      );
    }

    const config = await loadTelegramConfig();
    const check = isTelegramConfigured(config);
    if (!check.configured && !parsed.data.chatId) {
      return apiError(
        `Bot Telegram belum siap (${check.missing.join(', ')}).`,
        503
      );
    }

    const targets = parsed.data.chatId
      ? [parsed.data.chatId]
      : getApprovedRecipientChatIds(config);

    if (targets.length === 0) {
      return apiError(
        'Belum ada penerima Telegram yang disetujui untuk menerima laporan.',
        400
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
        502
      );
    }

    return apiOk({
      date: summary.date,
      type: parsed.data.type,
      sentCount,
    });
  } catch (err) {
    console.error('POST /api/admin/telegram/send error:', err);
    return apiError('Gagal memproses pengiriman ringkasan Telegram.', 500);
  }
}
