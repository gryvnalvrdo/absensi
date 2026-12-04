import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import {
  buildDailyTelegramSummary,
  getAllowedTelegramChatIds,
  isTelegramConfigured,
  sendTelegramMessage,
} from '@/lib/telegram/bot';

const sendBodySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD.')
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

  const config = isTelegramConfigured();
  if (!config.configured) {
    return apiError(
      `Bot Telegram belum dikonfigurasi (${config.missing.join(', ')}). Tambahkan environment variable di Vercel untuk mengaktifkan pengiriman ke Telegram HR.`,
      503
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
      parsed.error.issues[0]?.message ?? 'Tanggal laporan tidak valid.',
      400
    );
  }

  try {
    const summary = await buildDailyTelegramSummary(parsed.data.date, 'all');
    const chatIds = getAllowedTelegramChatIds();
    const results = await Promise.all(
      chatIds.map((chatId) => sendTelegramMessage(chatId, summary.text))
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
      sentCount,
    });
  } catch (err) {
    console.error('POST /api/admin/telegram/send error:', err);
    return apiError('Gagal memproses pengiriman ringkasan Telegram.', 500);
  }
}
