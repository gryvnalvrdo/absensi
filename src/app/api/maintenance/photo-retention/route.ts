import { NextResponse } from 'next/server';
import { apiError, apiOk } from '@/lib/apiResponse';
import { readPhotoRetentionDays } from '@/lib/attendance/policyStore';
import { drainResetPhotos, runPhotoRetention } from '@/lib/attendance/photoRetention';
import { extractBearerToken } from '@/lib/security/bearerToken';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isValidSecretToken } from '@/lib/telegram/security';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const bearer = extractBearerToken(request);
  if (!isValidSecretToken(bearer, process.env.CRON_SECRET)) {
    return apiError('Akses ditolak.', 401, headers);
  }
  try {
    const db = createAdminSupabaseClient();
    const resets = await drainResetPhotos(db);
    const result = { ...(await runPhotoRetention(db, await readPhotoRetentionDays())), resets };
    console.info('Retensi foto:', result);
    if (result.failed || resets.failed) {
      return NextResponse.json(
        {
          success: false,
          data: result,
          error: 'Sebagian penghapusan foto belum selesai.',
        },
        { status: 503, headers }
      );
    }
    return apiOk(result, 200, headers);
  } catch (err) {
    console.error('Retensi foto: gagal memeriksa kebijakan atau antrean.', err);
    return apiError('Tugas retensi belum berhasil.', 503, headers);
  }
}
