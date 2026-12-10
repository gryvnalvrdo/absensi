import 'server-only';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { mapWithConcurrency } from '@/lib/concurrency';
import { isMissingConfigObject } from '@/lib/notifications/storageObject';
import { deliverPush } from '@/lib/push/deliverPush';
import { loadOrCreateVapid, type VapidKeys } from '@/lib/push/vapidStore';
import { filterPushTargets, isAllowedPushEndpoint } from '@/lib/security/pushEndpoint';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';

export { filterPushTargets };
export type { VapidKeys };

const CONFIG_BUCKET = 'app-config';
const VAPID_KEYS_PATH = 'vapid-keys.json';
const PUSH_SUBJECT = 'mailto:admin@absensi.local';

export interface PushSubscriber {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  employeeId: string | null;
  employeeName: string | null;
  createdAt: string;
  updatedAt: string;
  revision: string;
}

export async function getOrCreateVapidKeys(): Promise<VapidKeys> {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (publicKey && privateKey) return { publicKey, privateKey, subject: PUSH_SUBJECT };
  if (publicKey || privateKey) throw new Error('VAPID key pair incomplete');

  const storage = createAdminSupabaseClient().storage;
  const bucket = storage.from(CONFIG_BUCKET);
  return loadOrCreateVapid(async () => {
    let result = await bucket.download(VAPID_KEYS_PATH);
    if (isMissingConfigObject(result.error, true) && !isMissingConfigObject(result.error)) {
      await storage.createBucket(CONFIG_BUCKET, {
        public: false, fileSizeLimit: 131_072, allowedMimeTypes: ['application/json'],
      });
      result = await bucket.download(VAPID_KEYS_PATH);
    }
    if (isMissingConfigObject(result.error)) {
      if ((await loadPushSubscribers()).length) throw new Error('Restore VAPID keys for existing subscribers');
      return null;
    }
    if (result.error || !result.data) throw new Error('VAPID key read failed');
    const parsed = JSON.parse(await result.data.text());
    if (typeof parsed?.publicKey !== 'string' || !parsed.publicKey ||
        typeof parsed.privateKey !== 'string' || !parsed.privateKey) throw new Error('Invalid stored VAPID keys');
    return { publicKey: parsed.publicKey, privateKey: parsed.privateKey, subject: parsed.subject || PUSH_SUBJECT };
  }, () => ({ ...generateVAPIDKeys(), subject: PUSH_SUBJECT }), async candidate => {
    const { error } = await bucket.upload(VAPID_KEYS_PATH, Buffer.from(JSON.stringify(candidate)), {
      upsert: false, contentType: 'application/json', cacheControl: '0',
    });
    return !error;
  });
}

export async function getPublicVapidKey(): Promise<string | null> {
  try {
    return (await getOrCreateVapidKeys()).publicKey;
  } catch {
    console.warn('[push-store] VAPID key unavailable');
    return null;
  }
}

export async function loadPushSubscribers(): Promise<PushSubscriber[]> {
  const { data, error, count } = await createAdminSupabaseClient()
    .rpc('notification_list_push_subscribers', {}, { count: 'exact' });
  if (error || !Array.isArray(data) || count !== data.length) throw new Error('Push subscriber list unavailable');
  return data.map(row => {
    if (typeof row.endpoint !== 'string' || !isAllowedPushEndpoint(row.endpoint) ||
        !row.revision || !row.p256dh || !row.auth) throw new Error('Invalid stored push subscription');
    return {
      endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth },
      employeeId: row.employee_id, employeeName: row.employee_name,
      createdAt: row.created_at, updatedAt: row.updated_at, revision: row.revision,
    };
  });
}

export async function upsertPushSubscriber(input: Pick<PushSubscriber, 'endpoint' | 'keys' | 'employeeId' | 'employeeName'>) {
  if (!isAllowedPushEndpoint(input.endpoint)) throw new Error('Invalid push endpoint');
  const { data, error } = await createAdminSupabaseClient().rpc('notification_upsert_push_subscriber', {
    p_endpoint: input.endpoint, p_p256dh: input.keys.p256dh, p_auth: input.keys.auth,
    p_employee_id: input.employeeId, p_employee_name: input.employeeName,
  });
  if (error || !Number.isInteger(data)) throw new Error('Push subscription not saved');
  return { totalSubscribers: data as number };
}

export async function removePushSubscriber(endpoint: string, revision: string | null = null) {
  const { data, error } = await createAdminSupabaseClient().rpc('notification_remove_push_subscriber', {
    p_endpoint: endpoint, p_revision: revision,
  });
  if (error || !Number.isInteger(data?.removed) || !Number.isInteger(data?.totalSubscribers)) {
    throw new Error('Push subscription removal not confirmed');
  }
  return data as { removed: number; totalSubscribers: number };
}

interface Reminder {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

/** Prepare local credentials/payload before acquiring any delivery claim. */
export async function preparePushReminder(payload: Reminder) {
  const vapidDetails = await getOrCreateVapidKeys();
  const json = JSON.stringify({ ...payload, url: payload.url ?? '/', tag: payload.tag ?? 'absensi-reminder' });
  return (sub: PushSubscriber) => deliverPush(sub,
    ({ endpoint, keys }) => sendNotification({ endpoint, keys }, json, { TTL: 3600, timeout: 8000, vapidDetails }),
    removePushSubscriber);
}

/** Explicit admin test sends are not scheduled deliveries. */
export async function sendWebPushReminder(params: Reminder & {
  excludeEmployeeIds?: Set<string>;
  onlyEmployeeIds?: Set<string>;
}) {
  const { excludeEmployeeIds, onlyEmployeeIds, ...payload } = params;
  const targets = filterPushTargets(await loadPushSubscribers(), { excludeEmployeeIds, onlyEmployeeIds });
  const result = { sent: 0, failed: 0, removed: 0, totalTargets: targets.length };
  if (!targets.length) return result;
  const send = await preparePushReminder(payload);
  await mapWithConcurrency(targets, 5, async sub => {
    const outcome = await send(sub);
    result[outcome.state === 'sent' ? 'sent' : 'failed']++;
    result.removed += outcome.removed ?? 0;
  });
  return result;
}
