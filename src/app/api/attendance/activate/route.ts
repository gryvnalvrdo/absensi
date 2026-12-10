import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import { acceptsDeviceActivation } from '@/lib/security/deviceActivation';
import {
  attachDeviceCookie, buildStoredDeviceToken, findEmployeeBoundToDevice,
  formatBoundDeviceToken, getDeviceCookieFromRequest, normalizeClientDeviceHash,
} from '@/lib/security/deviceBinding';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';

const noStore = { 'Cache-Control': 'private, no-store' };
const invalid = () => apiError('Kode aktivasi tidak berlaku. Hubungi HR untuk kode baru.', 403, noStore);
const schema = z.object({
  employeeId: z.string().uuid(), code: z.string().trim().min(1).max(40),
  deviceHash: z.string().trim().min(12).max(128),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return apiError('Asal permintaan tidak valid.', 403, noStore);
  const rate = checkRateLimit(`activate:${getClientIp(request)}`, 10, 15 * 60_000);
  if (!rate.allowed) return apiError('Terlalu banyak percobaan aktivasi.', 429, {
    ...noStore, 'Retry-After': String(rate.retryAfterSeconds),
  });
  const input = schema.safeParse(await request.json().catch(() => null));
  if (!input.success) return apiError('Data aktivasi tidak valid.', 400, noStore);
  const { employeeId, code, deviceHash } = input.data;
  const clientHash = normalizeClientDeviceHash(deviceHash);
  if (!clientHash) return apiError('Perangkat belum siap.', 400, noStore);
  try {
    const db = createAdminSupabaseClient();
    const { data, error } = await db.from('employees').select('pin_hash')
      .eq('id', employeeId).eq('is_active', true).maybeSingle();
    if (error) return apiError('Gagal memeriksa aktivasi.', 503, noStore);
    const marker: string | null = data?.pin_hash ?? null;
    if (!marker || !acceptsDeviceActivation(employeeId, marker, code)) return invalid();
    const owner = await findEmployeeBoundToDevice(db, clientHash, getDeviceCookieFromRequest(request));
    if (owner && owner.id !== employeeId) return apiError('HP sudah terhubung dengan anggota lain.', 409, noStore);
    // Rotate rather than promoting a pre-authentication cookie to a credential.
    const cookieId = randomUUID();
    const { data: linked, error: writeError } = await db.from('employees')
      .update({ pin_hash: formatBoundDeviceToken(buildStoredDeviceToken(clientHash, cookieId)) })
      .eq('id', employeeId).eq('is_active', true).eq('pin_hash', marker).select('id').maybeSingle();
    if (writeError) return apiError('Gagal mengaktifkan HP.', 503, noStore);
    if (!linked) return invalid();
    return attachDeviceCookie(apiOk({ activated: true }, 200, noStore), cookieId);
  } catch {
    return apiError('Layanan aktivasi belum tersedia. Coba kembali.', 503, noStore);
  }
}
