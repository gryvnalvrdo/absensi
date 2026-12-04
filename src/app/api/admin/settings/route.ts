import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { parseClockToSeconds } from '@/lib/attendance/policyConfig';
import {
  loadAttendancePolicy,
  saveAttendancePolicy,
} from '@/lib/attendance/policyStore';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';

const clockFieldSchema = z
  .string()
  .trim()
  .refine((v) => parseClockToSeconds(v) !== null, {
    message: 'Format jam harus HH:MM (contoh 08:30).',
  });

const updateSettingsSchema = z
  .object({
    companyName: z
      .string()
      .trim()
      .min(2, 'Nama perusahaan minimal 2 karakter.')
      .max(80, 'Nama perusahaan maksimal 80 karakter.'),
    enforceSchedule: z.boolean(),
    checkInStartTime: clockFieldSchema,
    checkInEndTime: clockFieldSchema,
    checkOutStartTime: clockFieldSchema,
    enforceSingleDevicePerDay: z.boolean(),
    photoRetentionDays: z.number().refine((v) => [0, 30, 60, 90, 180].includes(v), {
      message: 'Retensi foto harus 0, 30, 60, 90, atau 180 hari.',
    }),
  })
  .superRefine((val, ctx) => {
    const startSec = parseClockToSeconds(val.checkInStartTime) ?? 0;
    const endSec = parseClockToSeconds(val.checkInEndTime) ?? 0;
    const outSec = parseClockToSeconds(val.checkOutStartTime) ?? 0;

    if (endSec <= startSec) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Jam selesai absen masuk harus lebih besar dari jam mulai.',
        path: ['checkInEndTime'],
      });
    }
    if (outSec <= endSec) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Jam absen pulang harus lebih besar dari jam selesai absen masuk.',
        path: ['checkOutStartTime'],
      });
    }
  });

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const policy = await loadAttendancePolicy();
    return apiOk({ policy });
  } catch (err) {
    console.error('GET /api/admin/settings error:', err);
    return apiError('Gagal memuat pengaturan aplikasi.', 500);
  }
}

export async function PUT(request: Request) {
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

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Pengaturan tidak valid.',
      400
    );
  }

  try {
    const saved = await saveAttendancePolicy({
      ...parsed.data,
      updatedAt: '',
    });

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk({ policy: saved });
  } catch (err) {
    console.error('PUT /api/admin/settings error:', err);
    return apiError('Gagal menyimpan pengaturan.', 500);
  }
}
