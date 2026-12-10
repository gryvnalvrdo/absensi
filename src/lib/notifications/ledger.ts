import 'server-only';
import type { DeliveryLedger } from '@/lib/notifications/delivery';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';

export const notificationLedger: DeliveryLedger = {
  async claim(date, type, hash, token) {
    const { data, error } = await createAdminSupabaseClient().rpc('notification_claim_delivery', {
      p_date: date, p_type: type, p_recipient_hash: hash, p_token: token,
    });
    if (error || !['acquired', 'sent', 'failed', 'unknown', 'in_progress'].includes(data)) {
      throw new Error('Notification claim unavailable');
    }
    return data;
  },
  async finish(token, outcome) {
    const { data, error } = await createAdminSupabaseClient().rpc('notification_finish_delivery', {
      p_token: token, p_state: outcome.state,
      p_retry_seconds: outcome.state === 'failed' ? outcome.retryAfterSeconds ?? 60 : 0,
    });
    if (error || data !== true) throw new Error('Notification completion not confirmed');
  },
};
