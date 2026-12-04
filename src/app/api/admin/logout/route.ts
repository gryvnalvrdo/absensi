import { apiError, apiOk } from '@/lib/apiResponse';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { isSupabaseConfigured } from '@/lib/supabase/env';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403
    );
  }

  if (!isSupabaseConfigured()) {
    return apiOk({ signedOut: true });
  }

  try {
    const supabase = await createServerSupabaseClient();
    await supabase.auth.signOut();
    return apiOk({ signedOut: true });
  } catch (err) {
    console.error('POST /api/admin/logout error:', err);
    return apiError('Gagal keluar dari sesi admin.', 500);
  }
}
