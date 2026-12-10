import { isDefiniteRejection, type ProviderOutcome } from '@/lib/notifications/delivery';
import { isAllowedPushEndpoint } from '@/lib/security/pushEndpoint';

export async function deliverPush<T extends { endpoint: string; revision: string }>(
  sub: T, send: (sub: T) => Promise<unknown>,
  expire: (endpoint: string, revision: string) => Promise<{ removed: number }>
): Promise<ProviderOutcome & { removed?: number }> {
  if (!isAllowedPushEndpoint(sub.endpoint)) return { state: 'failed' };
  try {
    await send(sub);
    return { state: 'sent' };
  } catch (err) {
    const code = err && typeof err === 'object' && 'statusCode' in err ? Number(err.statusCode) : 0;
    if (!isDefiniteRejection(code)) return { state: 'unknown' };
    if (code === 404 || code === 410) {
      try {
        // A delayed provider response cannot remove a refreshed subscription.
        const { removed } = await expire(sub.endpoint, sub.revision);
        return { state: 'failed', removed };
      } catch {
        console.warn('[push-store] Expired subscription removal not confirmed');
      }
    }
    if (code === 429 && err && typeof err === 'object' && 'headers' in err) {
      const value = (err.headers as Record<string, unknown> | undefined)?.['retry-after'];
      if (typeof value === 'string') {
        const delay = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
        if (Number.isFinite(delay) && delay > 0) return { state: 'failed', retryAfterSeconds: Math.min(delay, 2147483647) };
      }
    }
    return { state: 'failed' };
  }
}
