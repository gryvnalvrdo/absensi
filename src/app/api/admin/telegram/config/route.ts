import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { ConfigVersionConflictError } from '@/lib/supabase/configDocumentStore';
import { buildDailyTelegramSummary } from '@/lib/telegram/bot';
import {
  loadTelegramConfig,
  loadTelegramConfigWithVersion,
  saveTelegramConfig,
} from '@/lib/telegram/configStore';
import { parseTimeToMinutes } from '@/lib/telegram/scheduleConfig';

const timeFieldSchema = z
  .string()
  .trim()
  .refine((v) => parseTimeToMinutes(v) !== null, {
    message: 'Format jam harus HH:MM (contoh 10:00 atau 18:00).',
  });

const updateConfigSchema = z.object({
  timezone: z.enum(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']),
  activeDays: z.enum(['all', 'mon_fri', 'mon_sat']),
  morningEnabled: z.boolean(),
  morningTime: timeFieldSchema,
  eveningEnabled: z.boolean(),
  eveningTime: timeFieldSchema,
  skipIfNoAttendance: z.boolean().optional(),
  morningTitle: z
    .string()
    .trim()
    .min(2, 'Judul rekap pagi minimal 2 karakter.')
    .max(80, 'Judul maksimal 80 karakter.'),
  eveningTitle: z
    .string()
    .trim()
    .min(2, 'Judul rekap harian minimal 2 karakter.')
    .max(80, 'Judul maksimal 80 karakter.'),
  customFooterNote: z.string().trim().max(300, 'Catatan maksimal 300 karakter.'),
});

const NO_STORE = { 'Cache-Control': 'private, no-store' };

async function buildConfigPayload() {
  const config = await loadTelegramConfig();
  const [morningSummary, eveningSummary] = await Promise.all([
    buildDailyTelegramSummary(undefined, 'morning', config),
    buildDailyTelegramSummary(undefined, 'evening', config),
  ]);

  return {
    config,
    botTokenConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
    webhookSecretConfigured: Boolean(
      process.env.TELEGRAM_WEBHOOK_SECRET?.trim()
    ),
    previewMorningHtml: morningSummary.text,
    previewEveningHtml: eveningSummary.text,
  };
}

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      { 'Cache-Control': 'private, no-store' }
    );
  }

  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    return apiOk(await buildConfigPayload(), 200, {
      'Cache-Control': 'private, no-store',
    });
  } catch (err) {
    console.error('GET /api/admin/telegram/config error:', err);
    return apiError('Gagal memuat pengaturan bot Telegram.', 500);
  }
}

export async function PUT(request: Request) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400, NO_STORE);
  }

  const parsed = updateConfigSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Pengaturan jadwal tidak valid.',
      400,
      NO_STORE
    );
  }

  try {
    const { config: current, version: expectedVersion } =
      await loadTelegramConfigWithVersion({ bypassCache: true });
    const now = new Date();
    const { dateStr: todayStr, timeSeconds } = getLocalDateTimeParts(
      now,
      parsed.data.timezone
    );
    const nowMinutes = Math.floor(timeSeconds / 60);

    let nextMorningSent = current.lastMorningSentDate;
    if (parsed.data.morningTime !== current.morningTime) {
      const targetMins = parseTimeToMinutes(parsed.data.morningTime);
      if (targetMins !== null && targetMins > nowMinutes) {
        nextMorningSent =
          nextMorningSent === todayStr ? null : nextMorningSent;
      }
    }

    let nextEveningSent = current.lastEveningSentDate;
    if (parsed.data.eveningTime !== current.eveningTime) {
      const targetMins = parseTimeToMinutes(parsed.data.eveningTime);
      if (targetMins !== null && targetMins > nowMinutes) {
        nextEveningSent =
          nextEveningSent === todayStr ? null : nextEveningSent;
      }
    }

    const updated = await saveTelegramConfig(
      {
        ...current,
        ...parsed.data,
        skipIfNoAttendance:
          parsed.data.skipIfNoAttendance ?? current.skipIfNoAttendance,
        lastMorningSentDate: nextMorningSent,
        lastEveningSentDate: nextEveningSent,
      },
      { expectedVersion }
    );

    const [morningSummary, eveningSummary] = await Promise.all([
      buildDailyTelegramSummary(undefined, 'morning', updated),
      buildDailyTelegramSummary(undefined, 'evening', updated),
    ]);

    return apiOk(
      {
        config: updated,
        botTokenConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
        webhookSecretConfigured: Boolean(
          process.env.TELEGRAM_WEBHOOK_SECRET?.trim()
        ),
        previewMorningHtml: morningSummary.text,
        previewEveningHtml: eveningSummary.text,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    if (err instanceof ConfigVersionConflictError) {
      return apiError(err.message, 409, NO_STORE);
    }
    console.error('PUT /api/admin/telegram/config error:', err);
    return apiError(
      'Gagal menyimpan pengaturan bot Telegram.',
      500,
      NO_STORE
    );
  }
}
