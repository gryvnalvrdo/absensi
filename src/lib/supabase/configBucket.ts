import 'server-only';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';

export const CONFIG_BUCKET = 'app-config';

/** Memastikan bucket privat `app-config` tersedia untuk aset & cadangan JSON. */
export async function ensureConfigBucket(
  adminClient: ReturnType<typeof createAdminSupabaseClient>,
  logTag = 'config-bucket'
): Promise<void> {
  const { error } = await adminClient.storage.createBucket(CONFIG_BUCKET, {
    public: false,
    fileSizeLimit: 131_072,
    allowedMimeTypes: ['application/json'],
  });
  if (
    error &&
    !error.message.toLowerCase().includes('already exists') &&
    !error.message.toLowerCase().includes('duplicate')
  ) {
    console.warn(`[${logTag}] createBucket warning:`, error.message);
  }
}
