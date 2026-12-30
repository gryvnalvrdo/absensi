import { apiError, apiOk } from '@/lib/apiResponse';
import { ADMIN_PORTAL_PATH } from '@/lib/constants';
import {
  getAdminSessionOrNull,
  invalidateAdminRoleCache,
} from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { isSupabaseConfigured } from '@/lib/supabase/env';
import {
  clearSupabaseAuthCookies,
  createServerSupabaseClient,
} from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403
    );
  }

  if (!isSupabaseConfigured()) {
    return apiOk({ signedOut: true, redirectTo: '/' }, 200, NO_STORE);
  }

  try {
    const existingSession = await getAdminSessionOrNull();
    const redirectTo = existingSession ? ADMIN_PORTAL_PATH : '/';
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.signOut();
    invalidateAdminRoleCache();
    if (error) {
      // Saat server Auth gagal dihubungi, auth-js tidak menghapus sesi lokal.
      // Hapus cookie secara eksplisit dan laporkan bahwa sesi di server
      // mungkin masih aktif, alih-alih melaporkan logout berhasil.
      console.error('POST /api/admin/logout signOut error:', error);
      await clearSupabaseAuthCookies();
      return apiError(
        'Sesi di perangkat ini sudah dihapus, tetapi server gagal mengakhiri sesi. Silakan login lalu keluar lagi untuk memastikan.',
        502,
        NO_STORE
      );
    }
    return apiOk({ signedOut: true, redirectTo }, 200, NO_STORE);
  } catch (err) {
    console.error('POST /api/admin/logout error:', err);
    invalidateAdminRoleCache();
    await clearSupabaseAuthCookies();
    return apiError('Gagal keluar dari sesi admin.', 500, NO_STORE);
  }
}
