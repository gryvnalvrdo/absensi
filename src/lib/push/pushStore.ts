import 'server-only';
import {
  generateVAPIDKeys,
  sendNotification,
  setVapidDetails,
} from 'web-push';
import { mapWithConcurrency } from '@/lib/concurrency';
import {
  isAllowedPushEndpoint,
  MAX_PUSH_SUBSCRIBERS,
} from '@/lib/security/pushEndpoint';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';

const CONFIG_BUCKET = 'app-config';
const VAPID_KEYS_PATH = 'vapid-keys.json';
const SUBSCRIPTIONS_PATH = 'push-subscriptions.json';
const PUSH_SUBJECT = 'mailto:admin@absensi.local';

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface PushSubscriber {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  employeeId: string | null;
  employeeName: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PushSubscriptionsFile {
  subscribers: PushSubscriber[];
  updatedAt: string;
}

async function ensureConfigBucket(
  adminClient: ReturnType<typeof createAdminSupabaseClient>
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
    console.warn('[push-store] createBucket warning:', error.message);
  }
}

export async function getOrCreateVapidKeys(): Promise<VapidKeys> {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) {
    return {
      publicKey: envPublic,
      privateKey: envPrivate,
      subject: PUSH_SUBJECT,
    };
  }

  const adminClient = createAdminSupabaseClient();

  try {
    const { data, error } = await adminClient.storage
      .from(CONFIG_BUCKET)
      .download(VAPID_KEYS_PATH);

    if (!error && data) {
      const parsed = JSON.parse(await data.text()) as Partial<VapidKeys>;
      if (parsed.publicKey && parsed.privateKey) {
        return {
          publicKey: parsed.publicKey,
          privateKey: parsed.privateKey,
          subject: parsed.subject || PUSH_SUBJECT,
        };
      }
    }
  } catch {
    // Akan generate key baru di bawah
  }

  await ensureConfigBucket(adminClient);
  const generated = generateVAPIDKeys();
  const next: VapidKeys = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject: PUSH_SUBJECT,
  };

  const buffer = Buffer.from(JSON.stringify(next, null, 2), 'utf8');
  const { error: uploadErr } = await adminClient.storage
    .from(CONFIG_BUCKET)
    .upload(VAPID_KEYS_PATH, buffer, {
      upsert: true,
      contentType: 'application/json',
      cacheControl: '0',
    });

  if (uploadErr) {
    throw new Error(`Gagal menyimpan VAPID keys: ${uploadErr.message}`);
  }

  return next;
}

export async function getPublicVapidKey(): Promise<string | null> {
  try {
    const keys = await getOrCreateVapidKeys();
    return keys.publicKey;
  } catch (err) {
    console.warn('[push-store] getPublicVapidKey warning:', err);
    return null;
  }
}

export async function loadPushSubscribers(): Promise<PushSubscriber[]> {
  const adminClient = createAdminSupabaseClient();
  try {
    const { data, error } = await adminClient.storage
      .from(CONFIG_BUCKET)
      .download(SUBSCRIPTIONS_PATH);
    if (error || !data) {
      return [];
    }
    const parsed = JSON.parse(await data.text()) as Partial<PushSubscriptionsFile>;
    if (!Array.isArray(parsed.subscribers)) {
      return [];
    }
    return parsed.subscribers.filter(
      (item): item is PushSubscriber =>
        Boolean(
          item &&
            typeof item.endpoint === 'string' &&
            isAllowedPushEndpoint(item.endpoint) &&
            item.keys &&
            typeof item.keys.p256dh === 'string' &&
            typeof item.keys.auth === 'string'
        )
    );
  } catch {
    return [];
  }
}

async function savePushSubscribers(
  subscribers: PushSubscriber[]
): Promise<void> {
  const adminClient = createAdminSupabaseClient();
  await ensureConfigBucket(adminClient);

  const payload: PushSubscriptionsFile = {
    subscribers,
    updatedAt: new Date().toISOString(),
  };

  const buffer = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
  const { error } = await adminClient.storage
    .from(CONFIG_BUCKET)
    .upload(SUBSCRIPTIONS_PATH, buffer, {
      upsert: true,
      contentType: 'application/json',
      cacheControl: '0',
    });

  if (error) {
    throw new Error(`Gagal menyimpan langganan notifikasi: ${error.message}`);
  }
}

export async function upsertPushSubscriber(input: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  employeeId?: string | null;
  employeeName?: string | null;
}): Promise<{ totalSubscribers: number }> {
  const existing = await loadPushSubscribers();
  const nowIso = new Date().toISOString();
  const idx = existing.findIndex((s) => s.endpoint === input.endpoint);

  if (idx >= 0) {
    const prev = existing[idx]!;
    existing[idx] = {
      ...prev,
      keys: input.keys,
      employeeId:
        input.employeeId !== undefined ? input.employeeId : prev.employeeId,
      employeeName:
        input.employeeName !== undefined
          ? input.employeeName
          : prev.employeeName,
      updatedAt: nowIso,
    };
  } else {
    existing.push({
      endpoint: input.endpoint,
      keys: input.keys,
      employeeId: input.employeeId ?? null,
      employeeName: input.employeeName ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  await savePushSubscribers(
    existing
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, MAX_PUSH_SUBSCRIBERS)
  );
  return { totalSubscribers: Math.min(existing.length, MAX_PUSH_SUBSCRIBERS) };
}

export async function removePushSubscriber(
  endpoint: string
): Promise<{ totalSubscribers: number }> {
  const existing = await loadPushSubscribers();
  const filtered = existing.filter((s) => s.endpoint !== endpoint);
  if (filtered.length !== existing.length) {
    await savePushSubscribers(filtered);
  }
  return { totalSubscribers: filtered.length };
}

export async function sendWebPushReminder(params: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  excludeEmployeeIds?: Set<string>;
  onlyEmployeeIds?: Set<string>;
}): Promise<{
  sent: number;
  failed: number;
  removed: number;
  totalTargets: number;
}> {
  const allSubs = await loadPushSubscribers();
  if (allSubs.length === 0) {
    return { sent: 0, failed: 0, removed: 0, totalTargets: 0 };
  }

  const targets = allSubs.filter((sub) => {
    if (
      params.excludeEmployeeIds &&
      sub.employeeId &&
      params.excludeEmployeeIds.has(sub.employeeId)
    ) {
      return false;
    }
    if (
      params.onlyEmployeeIds &&
      sub.employeeId &&
      !params.onlyEmployeeIds.has(sub.employeeId)
    ) {
      return false;
    }
    return true;
  });

  if (targets.length === 0) {
    return { sent: 0, failed: 0, removed: 0, totalTargets: 0 };
  }

  const keys = await getOrCreateVapidKeys();
  setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);

  const payloadJson = JSON.stringify({
    title: params.title,
    body: params.body,
    url: params.url ?? '/',
    tag: params.tag ?? 'absensi-reminder',
  });

  let sent = 0;
  let failed = 0;
  const expiredEndpoints = new Set<string>();

  await mapWithConcurrency(targets, 10, async (sub) => {
    try {
      await sendNotification(
        {
          endpoint: sub.endpoint,
          keys: sub.keys,
        },
        payloadJson,
        { TTL: 3600 }
      );
      sent += 1;
    } catch (err) {
      failed += 1;
      const statusCode =
        err && typeof err === 'object' && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        expiredEndpoints.add(sub.endpoint);
      }
    }
  });

  if (expiredEndpoints.size > 0) {
    const cleaned = allSubs.filter((s) => !expiredEndpoints.has(s.endpoint));
    await savePushSubscribers(cleaned);
  }

  return {
    sent,
    failed,
    removed: expiredEndpoints.size,
    totalTargets: targets.length,
  };
}
