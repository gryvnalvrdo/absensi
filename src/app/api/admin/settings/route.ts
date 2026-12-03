import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import {
  normalizeTimeForDb,
  timeStringToSeconds,
} from '@/lib/date/timeHelper';
import { requireAdmin } from '@/lib/security/authGuard';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type { AppSettings } from '@/types/attendance';

const timeField = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Format jam harus HH:MM.');

const settingsUpdateSchema = z.object({
  office_name: z
    .string()
    .trim()
    .min(2, 'Nama lokasi minimal 2 karakter.')
    .max(120),
  office_lat: z.coerce.number().min(-90).max(90),
  office_lng: z.coerce.number().min(-180).max(180),
  radius_meters: z.coerce
    .number()
    .int('Radius harus bilangan bulat.')
    .min(10, 'Radius minimal 10 meter.')
    .max(5000, 'Radius maksimal 5000 meter.'),
  open_time: timeField,
  work_start_time: timeField,
  late_tolerance_minutes: z.coerce.number().int().min(0).max(180),
  checkout_open_time: timeField,
  work_end_time: timeField,
  close_time: timeField,
  min_checkout_minutes: z.coerce.number().int().min(0).max(720),
  timezone: z.enum(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']),
  require_pin: z.boolean(),
});

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const settings = await fetchAppSettings();
    return apiOk(settings);
  } catch (err) {
    console.error('GET /api/admin/settings error:', err);
    return apiError('Gagal memuat pengaturan aplikasi.', 500);
  }
}

export async function PUT(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400);
  }

  const parsed = settingsUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data pengaturan tidak valid.',
      400
    );
  }

  const s = parsed.data;
  const openSec = timeStringToSeconds(s.open_time);
  const workStartSec = timeStringToSeconds(s.work_start_time);
  const checkoutOpenSec = timeStringToSeconds(s.checkout_open_time);
  const workEndSec = timeStringToSeconds(s.work_end_time);
  const closeSec = timeStringToSeconds(s.close_time);

  if (openSec > workStartSec) {
    return apiError(
      'Jam buka absen masuk tidak boleh lebih lambat dari batas jam masuk tepat waktu.',
      400
    );
  }

  if (checkoutOpenSec > workEndSec) {
    return apiError(
      'Jam mulai buka absen pulang tidak boleh lebih lambat dari jam pulang standar.',
      400
    );
  }

  if (openSec >= closeSec || workEndSec > closeSec) {
    return apiError(
      'Jam tutup harian harus lebih akhir daripada jam buka dan jam pulang standar.',
      400
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();
    const { data, error } = await adminClient
      .from('app_settings')
      .update({
        office_name: s.office_name,
        office_lat: s.office_lat,
        office_lng: s.office_lng,
        radius_meters: s.radius_meters,
        open_time: normalizeTimeForDb(s.open_time),
        work_start_time: normalizeTimeForDb(s.work_start_time),
        late_tolerance_minutes: s.late_tolerance_minutes,
        checkout_open_time: normalizeTimeForDb(s.checkout_open_time),
        work_end_time: normalizeTimeForDb(s.work_end_time),
        close_time: normalizeTimeForDb(s.close_time),
        min_checkout_minutes: s.min_checkout_minutes,
        timezone: s.timezone,
        require_pin: s.require_pin,
      })
      .eq('id', 1)
      .select('*')
      .single();

    if (error || !data) {
      return apiError('Gagal menyimpan perubahan pengaturan.', 500);
    }

    return apiOk(data as AppSettings);
  } catch (err) {
    console.error('PUT /api/admin/settings error:', err);
    return apiError('Terjadi kesalahan saat menyimpan pengaturan.', 500);
  }
}
