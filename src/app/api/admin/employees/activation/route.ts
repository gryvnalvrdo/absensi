import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import { requireAdmin } from '@/lib/security/authGuard';
import { newDeviceActivation } from '@/lib/security/deviceActivation';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';

const noStore = { 'Cache-Control': 'private, no-store' };

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return apiError('Asal permintaan tidak valid.', 403, noStore);
  const auth = await requireAdmin({ strict: true });
  if (!auth.authorized) return auth.response;
  const input = z.object({ id: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!input.success) return apiError('ID anggota tidak valid.', 400, noStore);
  const { id } = input.data;
  const { code, marker, expiresAt } = newDeviceActivation(id);
  // One update revokes both the previous binding and any earlier activation code.
  const { data, error } = await createAdminSupabaseClient().from('employees')
    .update({ pin_hash: marker }).eq('id', id).eq('is_active', true).select('id').maybeSingle();
  if (error) return apiError('Kode aktivasi gagal diterbitkan.', 500, noStore);
  if (!data) return apiError('Anggota aktif tidak ditemukan.', 404, noStore);
  return apiOk({ code, expiresAt }, 200, noStore);
}
