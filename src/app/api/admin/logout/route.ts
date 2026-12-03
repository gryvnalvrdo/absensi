import { apiError, apiOk } from '@/lib/apiResponse';
import { isSupabaseConfigured } from '@/lib/supabase/env';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function POST() {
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
