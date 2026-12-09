import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { sendTelegramMessage } from '@/lib/telegram/bot';
import {
  loadTelegramConfig,
  saveTelegramConfig,
} from '@/lib/telegram/configStore';

const addRecipientSchema = z.object({
  chatId: z
    .string()
    .trim()
    .regex(/^-?\d+$/, 'Chat ID harus berupa angka (contoh: 6262437932 atau -100...).'),
  name: z
    .string()
    .trim()
    .min(2, 'Nama minimal 2 karakter.')
    .max(80, 'Nama maksimal 80 karakter.'),
});

const patchRecipientSchema = z.object({
  chatId: z.string().trim().regex(/^-?\d+$/, 'Chat ID tidak valid.'),
  status: z.enum(['approved', 'pending', 'blocked']).optional(),
  name: z.string().trim().min(2).max(80).optional(),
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400);
  }

  const parsed = addRecipientSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data penerima tidak valid.',
      400
    );
  }

  try {
    const config = await loadTelegramConfig({ bypassCache: true });
    const nowIso = new Date().toISOString();
    const idx = config.recipients.findIndex(
      (r) => r.chatId === parsed.data.chatId
    );

    if (idx >= 0) {
      config.recipients[idx] = {
        ...config.recipients[idx]!,
        name: parsed.data.name,
        status: 'approved',
      };
    } else {
      config.recipients.unshift({
        chatId: parsed.data.chatId,
        name: parsed.data.name,
        username: null,
        chatType: parsed.data.chatId.startsWith('-') ? 'group' : 'private',
        status: 'approved',
        lastMessage: null,
        lastSeenAt: nowIso,
        addedAt: nowIso,
      });
    }

    config.dismissedEnvIds = config.dismissedEnvIds.filter(
      (id) => id !== parsed.data.chatId
    );

    const saved = await saveTelegramConfig(config);
    after(() => broadcastAttendanceChange({ date: '', source: 'telegram' }));
    return apiOk({ config: saved }, 201);
  } catch (err) {
    console.error('POST /api/admin/telegram/recipients error:', err);
    return apiError('Gagal menambahkan penerima Telegram.', 500);
  }
}

export async function PATCH(request: Request) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400);
  }

  const parsed = patchRecipientSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Pembaruan penerima tidak valid.',
      400
    );
  }

  try {
    const config = await loadTelegramConfig({ bypassCache: true });
    const idx = config.recipients.findIndex(
      (r) => r.chatId === parsed.data.chatId
    );
    if (idx === -1) {
      return apiError('Penerima Telegram tidak ditemukan.', 404);
    }

    const prev = config.recipients[idx]!;
    const wasPending = prev.status === 'pending';
    const nextStatus = parsed.data.status ?? prev.status;

    config.recipients[idx] = {
      ...prev,
      name: parsed.data.name ?? prev.name,
      status: nextStatus,
    };

    const saved = await saveTelegramConfig(config);

    if (wasPending && nextStatus === 'approved') {
      after(async () => {
        await sendTelegramMessage(
          prev.chatId,
          'Akun Anda telah <b>disetujui Admin</b>. Anda sekarang akan menerima rekap otomatis dan dapat memakai /rekap atau /pagi.'
        );
      });
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'telegram' }));
    return apiOk({ config: saved });
  } catch (err) {
    console.error('PATCH /api/admin/telegram/recipients error:', err);
    return apiError('Gagal memperbarui status penerima Telegram.', 500);
  }
}

export async function DELETE(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const chatId = searchParams.get('chatId')?.trim() ?? '';
  if (!/^-?\d+$/.test(chatId)) {
    return apiError('Chat ID tidak valid.', 400);
  }

  try {
    const config = await loadTelegramConfig({ bypassCache: true });
    config.recipients = config.recipients.filter((r) => r.chatId !== chatId);
    if (!config.dismissedEnvIds.includes(chatId)) {
      config.dismissedEnvIds.push(chatId);
    }

    const saved = await saveTelegramConfig(config);
    after(() => broadcastAttendanceChange({ date: '', source: 'telegram' }));
    return apiOk({ config: saved });
  } catch (err) {
    console.error('DELETE /api/admin/telegram/recipients error:', err);
    return apiError('Gagal menghapus penerima Telegram.', 500);
  }
}
