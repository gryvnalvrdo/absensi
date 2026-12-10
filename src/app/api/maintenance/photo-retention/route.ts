import { NextResponse } from 'next/server';
import { readPhotoRetentionDays } from '@/lib/attendance/policyStore';
import { drainResetPhotos, runPhotoRetention } from '@/lib/attendance/photoRetention';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isValidSecretToken } from '@/lib/telegram/security';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!isValidSecretToken(bearer, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Akses ditolak.' }, { status: 401, headers });
  }
  try {
    const db = createAdminSupabaseClient();
    const resets = await drainResetPhotos(db);
    const result = { ...await runPhotoRetention(db, await readPhotoRetentionDays()), resets };
    console.info('Retensi foto:', result);
    return NextResponse.json(result, { status: result.failed || resets.failed ? 503 : 200, headers });
  } catch {
    console.error('Retensi foto: gagal memeriksa kebijakan atau antrean.');
    return NextResponse.json({ error: 'Tugas retensi belum berhasil.' }, { status: 503, headers });
  }
}
