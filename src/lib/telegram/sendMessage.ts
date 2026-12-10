import { isDefiniteRejection, type ProviderOutcome } from '@/lib/notifications/delivery';
import type { TelegramInlineKeyboardMarkup } from '@/lib/telegram/scheduleConfig';
import { splitTelegramHtmlChunks } from '@/lib/telegram/security';

type SendResult = ProviderOutcome & { ok: boolean; error?: string };

export async function sendTelegramChunks(
  token: string | undefined, chatId: string, chunks: string[],
  replyMarkup?: TelegramInlineKeyboardMarkup, request: typeof fetch = fetch
): Promise<SendResult> {
  if (!token || !chunks.length) {
    return { ok: false, state: 'failed', error: !token ? 'TELEGRAM_BOT_TOKEN belum dikonfigurasi.' : 'Pesan Telegram kosong.' };
  }
  for (let i = 0; i < chunks.length; i++) {
    try {
      const res = await request(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId, text: chunks[i], parse_mode: 'HTML', disable_web_page_preview: true,
          ...(i === chunks.length - 1 && replyMarkup ? { reply_markup: replyMarkup } : {}),
        }),
        signal: AbortSignal.timeout(8000), cache: 'no-store', redirect: 'error',
      });
      const json = await res.json();
      if (res.ok && json?.ok === true && Number.isInteger(json.result?.message_id)) continue;
      // Replaying the whole summary after even one accepted chunk duplicates it.
      if (i === 0 && json?.ok === false && json.error_code === res.status && isDefiniteRejection(res.status)) {
        const delay = json.parameters?.retry_after;
        return { ok: false, state: 'failed', error: `Telegram HTTP ${res.status}`,
          ...(Number.isSafeInteger(delay) && delay > 0 ? { retryAfterSeconds: Math.min(delay, 2147483647) } : {}) };
      }
    } catch {
      // Includes timeout, connection loss and unparseable acknowledgement.
    }
    return { ok: false, state: 'unknown', error: 'Hasil pengiriman Telegram tidak dapat dipastikan.' };
  }
  return { ok: true, state: 'sent' };
}

export function sendTelegramMessage(
  chatId: string, htmlText: string, options?: { replyMarkup?: TelegramInlineKeyboardMarkup }
) {
  return sendTelegramChunks(process.env.TELEGRAM_BOT_TOKEN?.trim(), chatId,
    splitTelegramHtmlChunks(htmlText, 3800), options?.replyMarkup);
}
