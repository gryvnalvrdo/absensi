import type { SupabaseClient } from '@supabase/supabase-js';
import { STORAGE_BUCKET_NAME } from '@/lib/constants';

type PhotoField = 'check_in_photo_path' | 'check_out_photo_path';
const fields: PhotoField[] = ['check_in_photo_path', 'check_out_photo_path'];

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

export async function runPhotoRetention(db: SupabaseClient, days: number, now = Date.now()) {
  if (!Number.isSafeInteger(days) || days < 1) throw new Error('Masa simpan foto tidak valid.');
  const cutoff = new Date(now - days * 86_400_000).toISOString().slice(0, 10);
  const { data: logs, error } = await db.from('attendance_logs')
    .select('id,check_in_photo_path,check_out_photo_path').lt('attendance_date', cutoff)
    .or('check_in_photo_path.not.is.null,check_out_photo_path.not.is.null')
    .order('attendance_date').order('id').limit(100);
  if (error || !logs) throw new Error('Gagal membaca antrean retensi.');
  const counts = { scannedLogs: logs.length, removedFiles: 0, alreadyAbsent: 0, failed: 0 };
  for (const log of logs) {
    for (const field of fields) {
      const path = log[field];
      if (!path) continue;
      try {
        const outcome = await removeConfirmedPhoto(db, path);
        if (outcome === 'removed') counts.removedFiles++;
        else counts.alreadyAbsent++;
        const cleared = await db.from('attendance_logs').update({ [field]: null })
          .eq('id', log.id).eq(field, path);
        if (cleared.error) counts.failed++;
      } catch {
        counts.failed++;
      }
    }
  }
  return counts;
}

// Unlike expiry, a reset has already removed the path from the attendance row.
// The transactional outbox is the retry record until Storage confirms deletion.
export async function drainResetPhotos(db: SupabaseClient) {
  const { data, error } = await db.from('attendance_photo_removals')
    .select('path').order('queued_at').order('path').limit(100);
  if (error || !data) throw new Error('Gagal membaca antrean foto koreksi.');
  const counts = { removed: 0, alreadyAbsent: 0, failed: 0 };
  for (const { path } of data) {
    try {
      const outcome = await removeConfirmedPhoto(db, path);
      if (outcome === 'removed') counts.removed++;
      else counts.alreadyAbsent++;
      const ack = await db.from('attendance_photo_removals').delete().eq('path', path);
      if (ack.error) counts.failed++;
    } catch {
      counts.failed++;
    }
  }
  return counts;
}
