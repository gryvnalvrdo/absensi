import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { sendWebPushReminder } from '@/lib/push/pushStore';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';

const testPushSchema = z.object({
  type: z.enum(['morning', 'evening']).default('morning'),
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
    body = {};
  }

  const parsed = testPushSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('Jenis uji notifikasi tidak valid.', 400);
  }

  try {
    const policy = await loadAttendancePolicy();
    const isMorning = parsed.data.type === 'morning';
    const result = await sendWebPushReminder({
      title: isMorning
        ? `[Tes] Pengingat Absen Masuk — ${policy.companyName}`
        : `[Tes] Pengingat Absen Pulang — ${policy.companyName}`,
      body: isMorning
        ? `Jangan lupa absen masuk sebelum pukul ${policy.lateAfterTime} WITA.`
        : `Sudah pukul ${policy.checkOutStartTime} WITA. Silakan lakukan absen pulang.`,
      url: '/',
      tag: 'absensi-test',
    });

    return apiOk({
      sent: result.sent,
      failed: result.failed,
      removed: result.removed,
      totalSubscribers: result.totalTargets,
    });
  } catch (err) {
    console.error('POST /api/admin/push/test error:', err);
    return apiError('Gagal mengirim tes notifikasi web.', 500);
  }
}
