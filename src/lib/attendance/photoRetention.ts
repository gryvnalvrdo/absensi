import type { SupabaseClient } from '@supabase/supabase-js';
import { STORAGE_BUCKET_NAME } from '@/lib/constants';

type PhotoField = 'check_in_photo_path' | 'check_out_photo_path';
const fields: PhotoField[] = ['check_in_photo_path', 'check_out_photo_path'];
const STORAGE_REMOVE_BATCH_SIZE = 20;

/** Storage and Postgres are separate systems. Never drop the reference on an ambiguous result. */
export async function removeConfirmedPhoto(db: SupabaseClient, path: string) {
  const bucket = db.storage.from(STORAGE_BUCKET_NAME);
  const result = await bucket.remove([path]);
  if (result.error) throw new Error('Storage gagal menghapus foto.');
  if (result.data.some((file) => file.name === path)) return 'removed' as const;
  // Recover on retry when the object was deleted but the DB write failed.
  const check = await bucket.exists(path);
  if (!check.data && check.error && 'code' in check.error && check.error.code === 'NoSuchKey') {
    return 'absent' as const;
  }
  throw new Error('Penghapusan foto belum terkonfirmasi.');
}

async function removeConfirmedPhotoBatch(
  db: SupabaseClient,
  paths: string[]
): Promise<Map<string, 'removed' | 'absent' | 'failed'>> {
  const outcomes = new Map<string, 'removed' | 'absent' | 'failed'>();
  const uniquePaths = Array.from(new Set(paths.filter(Boolean)));
  if (uniquePaths.length === 0) return outcomes;

  const bucket = db.storage.from(STORAGE_BUCKET_NAME);

  for (let i = 0; i < uniquePaths.length; i += STORAGE_REMOVE_BATCH_SIZE) {
    const chunk = uniquePaths.slice(i, i + STORAGE_REMOVE_BATCH_SIZE);
    try {
      const result = await bucket.remove(chunk);
      if (result.error || !Array.isArray(result.data)) {
        if (chunk.length > 1) {
          for (const p of chunk) {
            try {
              const singleOutcome = await removeConfirmedPhoto(db, p);
              outcomes.set(p, singleOutcome);
            } catch {
              outcomes.set(p, 'failed');
            }
          }
        } else {
          for (const p of chunk) outcomes.set(p, 'failed');
        }
        continue;
      }

      const removedNames = new Set(result.data.map((f) => f.name));
      const missingFromResponse: string[] = [];

      for (const p of chunk) {
        if (removedNames.has(p)) {
          outcomes.set(p, 'removed');
        } else {
          missingFromResponse.push(p);
        }
      }

      if (missingFromResponse.length > 0) {
        await Promise.all(
          missingFromResponse.map(async (p) => {
            try {
              const check = await bucket.exists(p);
              if (
                !check.data &&
                check.error &&
                'code' in check.error &&
                check.error.code === 'NoSuchKey'
              ) {
                outcomes.set(p, 'absent');
              } else {
                outcomes.set(p, 'failed');
              }
            } catch {
              outcomes.set(p, 'failed');
            }
          })
        );
      }
    } catch {
      for (const p of chunk) outcomes.set(p, 'failed');
    }
  }

  return outcomes;
}

export async function runPhotoRetention(db: SupabaseClient, days: number, now = Date.now()) {
  if (!Number.isSafeInteger(days) || days < 0) throw new Error('Masa simpan foto tidak valid.');
  if (days === 0) {
    return {
      scannedLogs: 0,
      removedFiles: 0,
      alreadyAbsent: 0,
      failed: 0,
      skippedRetention: true,
    };
  }
  const cutoff = new Date(now - days * 86_400_000).toISOString().slice(0, 10);
  const { data: logs, error } = await db.from('attendance_logs')
    .select('id,check_in_photo_path,check_out_photo_path').lt('attendance_date', cutoff)
    .or('check_in_photo_path.not.is.null,check_out_photo_path.not.is.null')
    .order('attendance_date').order('id').limit(100);
  if (error || !logs) throw new Error('Gagal membaca antrean retensi.');

  const pendingOps: Array<{ logId: string; field: PhotoField; path: string }> = [];
  for (const log of logs) {
    for (const field of fields) {
      const path = log[field];
      if (path) pendingOps.push({ logId: log.id as string, field, path });
    }
  }

  const outcomes = await removeConfirmedPhotoBatch(
    db,
    pendingOps.map((op) => op.path)
  );
  const counts = { scannedLogs: logs.length, removedFiles: 0, alreadyAbsent: 0, failed: 0 };

  for (const op of pendingOps) {
    const outcome = outcomes.get(op.path) ?? 'failed';
    if (outcome === 'failed') {
      counts.failed++;
      continue;
    }
    if (outcome === 'removed') counts.removedFiles++;
    else counts.alreadyAbsent++;

    const cleared = await db
      .from('attendance_logs')
      .update({ [op.field]: null })
      .eq('id', op.logId)
      .eq(op.field, op.path);
    if (cleared.error) counts.failed++;
  }

  return counts;
}

// Unlike expiry, a reset has already removed the path from the attendance row.
// The transactional outbox is the retry record until Storage confirms deletion.
export async function drainResetPhotos(db: SupabaseClient) {
  const { data, error } = await db.from('attendance_photo_removals')
    .select('path').order('queued_at').order('path').limit(100);
  if (error || !data) throw new Error('Gagal membaca antrean foto koreksi.');

  const paths = data.map((row) => row.path as string);
  const outcomes = await removeConfirmedPhotoBatch(db, paths);
  const counts = { removed: 0, alreadyAbsent: 0, failed: 0 };
  const ackedPaths: string[] = [];

  for (const path of paths) {
    const outcome = outcomes.get(path) ?? 'failed';
    if (outcome === 'failed') {
      counts.failed++;
      continue;
    }
    if (outcome === 'removed') counts.removed++;
    else counts.alreadyAbsent++;
    ackedPaths.push(path);
  }

  if (ackedPaths.length > 0) {
    const ack = await db
      .from('attendance_photo_removals')
      .delete()
      .in('path', ackedPaths);
    if (ack.error) {
      // Fallback satu-per-satu agar kegagalan parsial terhitung tepat
      for (const path of ackedPaths) {
        const singleAck = await db
          .from('attendance_photo_removals')
          .delete()
          .eq('path', path);
        if (singleAck.error) counts.failed++;
      }
    }
  }

  return counts;
}
