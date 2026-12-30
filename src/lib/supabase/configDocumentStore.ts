import 'server-only';
import { isMissingConfigObject } from '@/lib/notifications/storageObject';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { CONFIG_BUCKET, ensureConfigBucket } from '@/lib/supabase/configBucket';

export class ConfigVersionConflictError extends Error {
  constructor(
    message = 'Konfigurasi baru saja diubah di tab atau permintaan lain. Muat ulang data terbaru lalu coba lagi.'
  ) {
    super(message);
    this.name = 'ConfigVersionConflictError';
  }
}

function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Mendeteksi error saat migrasi `008_wave3_app_config_table.sql` belum dijalankan. */
export function isMissingConfigTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  const codeStr = typeof code === 'string' ? code : '';
  const msgStr = typeof message === 'string' ? message.toLowerCase() : '';
  return (
    codeStr === '42P01' ||
    codeStr === '42883' ||
    codeStr === 'PGRST205' ||
    codeStr === 'PGRST202' ||
    msgStr.includes('app_config_documents') ||
    msgStr.includes('save_app_config_document')
  );
}

function isConflictRpcError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  const codeStr = typeof code === 'string' ? code : '';
  const msgStr = typeof message === 'string' ? message.toLowerCase() : '';
  return codeStr === '40001' || msgStr.includes('conflict');
}

function extractRpcVersion(data: unknown): number | null {
  if (Array.isArray(data) && data.length > 0) {
    const v = Number((data[0] as { version?: unknown })?.version);
    return Number.isFinite(v) ? v : null;
  }
  if (data && typeof data === 'object' && 'version' in data) {
    const v = Number((data as { version?: unknown }).version);
    return Number.isFinite(v) ? v : null;
  }
  return null;
}

async function readLegacyStorageJson<T extends object>(
  adminClient: ReturnType<typeof createAdminSupabaseClient>,
  legacyStoragePath: string,
  strictRead: boolean
): Promise<Partial<T> | null> {
  const { data, error } = await adminClient.storage
    .from(CONFIG_BUCKET)
    .download(legacyStoragePath);

  if (isMissingConfigObject(error, true)) {
    return null;
  }
  if (error || !data) {
    if (strictRead) {
      throw error ?? new Error(`Gagal membaca konfigurasi (${legacyStoragePath}).`);
    }
    return null;
  }

  const parsed = JSON.parse(await data.text()) as unknown;
  if (!isPlainJsonObject(parsed)) {
    if (strictRead) {
      throw new Error(`Format konfigurasi (${legacyStoragePath}) tidak valid.`);
    }
    return null;
  }
  return parsed as Partial<T>;
}

/**
 * Membaca dokumen konfigurasi dari tabel ACID `public.app_config_documents`.
 * Bila tabel belum dibuat (sebelum migrasi 008 dijalankan), otomatis fallback ke Storage.
 * Bila tabel sudah ada tetapi baris belum ada, menyalin data lama dari Storage sekali saja.
 */
export async function readConfigDocument<T extends object>(
  adminClient: ReturnType<typeof createAdminSupabaseClient>,
  options: {
    key: string;
    legacyStoragePath: string;
    strictRead?: boolean;
    logTag?: string;
  }
): Promise<{
  data: Partial<T> | null;
  version: number | null;
  source: 'table' | 'storage';
}> {
  const strictRead = options.strictRead ?? false;
  const logTag = options.logTag ?? options.key;

  const { data: row, error: dbError } = await adminClient
    .from('app_config_documents')
    .select('data, version, updated_at')
    .eq('key', options.key)
    .maybeSingle<{ data: unknown; version: number; updated_at: string }>();

  if (dbError) {
    if (isMissingConfigTableError(dbError)) {
      const legacy = await readLegacyStorageJson<T>(
        adminClient,
        options.legacyStoragePath,
        strictRead
      );
      return { data: legacy, version: null, source: 'storage' };
    }
    if (strictRead) {
      throw new Error(`Gagal membaca dokumen konfigurasi (${options.key}): ${dbError.message}`);
    }
    return { data: null, version: null, source: 'table' };
  }

  if (row) {
    if (!isPlainJsonObject(row.data)) {
      if (strictRead) {
        throw new Error(`Format dokumen konfigurasi (${options.key}) tidak valid.`);
      }
      return { data: null, version: Number(row.version) || 1, source: 'table' };
    }
    return {
      data: row.data as Partial<T>,
      version: Number(row.version) || 1,
      source: 'table',
    };
  }

  // Baris belum ada di tabel: cek Storage lama dan impor otomatis sekali jika tersedia
  let legacy: Partial<T> | null = null;
  try {
    legacy = await readLegacyStorageJson<T>(
      adminClient,
      options.legacyStoragePath,
      strictRead
    );
  } catch (err) {
    if (strictRead) throw err;
    return { data: null, version: 0, source: 'table' };
  }

  if (!legacy) {
    return { data: null, version: 0, source: 'table' };
  }

  const { data: seedRes, error: seedErr } = await adminClient.rpc(
    'save_app_config_document',
    {
      p_key: options.key,
      p_data: legacy,
      p_expected_version: 0,
    }
  );

  if (!seedErr) {
    return {
      data: legacy,
      version: extractRpcVersion(seedRes) ?? 1,
      source: 'table',
    };
  }

  if (isConflictRpcError(seedErr)) {
    const { data: racedRow } = await adminClient
      .from('app_config_documents')
      .select('data, version')
      .eq('key', options.key)
      .maybeSingle<{ data: unknown; version: number }>();
    if (racedRow && isPlainJsonObject(racedRow.data)) {
      return {
        data: racedRow.data as Partial<T>,
        version: Number(racedRow.version) || 1,
        source: 'table',
      };
    }
  } else {
    console.warn(`[${logTag}] Auto-seed to app_config_documents failed:`, seedErr.message);
  }

  return { data: legacy, version: null, source: 'storage' };
}

/**
 * Menyimpan dokumen konfigurasi secara atomik melalui RPC `save_app_config_document`.
 * Bila tabel/RPC belum tersedia, fallback ke Storage `app-config`.
 */
export async function saveConfigDocument<T extends object>(
  adminClient: ReturnType<typeof createAdminSupabaseClient>,
  options: {
    key: string;
    legacyStoragePath: string;
    data: T;
    expectedVersion?: number | null;
    logTag?: string;
  }
): Promise<{ version: number | null; source: 'table' | 'storage' }> {
  const logTag = options.logTag ?? options.key;

  const { data: rpcData, error: rpcError } = await adminClient.rpc(
    'save_app_config_document',
    {
      p_key: options.key,
      p_data: options.data,
      p_expected_version: options.expectedVersion ?? null,
    }
  );

  if (!rpcError) {
    const nextVersion = extractRpcVersion(rpcData);
    // Cadangan non-fatal ke Storage agar rollback darurat tetap aman
    try {
      await ensureConfigBucket(adminClient, logTag);
      await adminClient.storage
        .from(CONFIG_BUCKET)
        .upload(
          options.legacyStoragePath,
          Buffer.from(JSON.stringify(options.data, null, 2), 'utf8'),
          {
            upsert: true,
            contentType: 'application/json',
            cacheControl: '0',
          }
        );
    } catch (mirrorErr) {
      console.warn(`[${logTag}] Storage backup mirror skipped:`, mirrorErr);
    }
    return { version: nextVersion, source: 'table' };
  }

  if (isConflictRpcError(rpcError)) {
    throw new ConfigVersionConflictError();
  }

  if (!isMissingConfigTableError(rpcError)) {
    throw new Error(`Gagal menyimpan dokumen konfigurasi (${options.key}): ${rpcError.message}`);
  }

  await ensureConfigBucket(adminClient, logTag);
  const buffer = Buffer.from(JSON.stringify(options.data, null, 2), 'utf8');
  const { error: uploadError } = await adminClient.storage
    .from(CONFIG_BUCKET)
    .upload(options.legacyStoragePath, buffer, {
      upsert: true,
      contentType: 'application/json',
      cacheControl: '0',
    });

  if (uploadError) {
    throw new Error(`Gagal menyimpan konfigurasi (${options.legacyStoragePath}): ${uploadError.message}`);
  }

  return { version: null, source: 'storage' };
}
