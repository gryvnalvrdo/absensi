import { metric } from '@vercel/functions';
import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  GPS_LOW_ACCURACY_THRESHOLD_METERS,
  MIN_SESSION_AGE_MS,
  RATE_LIMIT_WINDOW_MS,
  STORAGE_BUCKET_NAME,
  SUBMIT_RATE_LIMIT_MAX,
} from '@/lib/constants';
import {
  calculateWorkDurationMinutes,
  evaluateCheckInWindow,
  evaluateCheckOutWindow,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import { haversineDistanceMeters, isValidCoordinate } from '@/lib/geo/haversine';
import { validateUploadedImage } from '@/lib/security/imageValidator';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { verifyPin } from '@/lib/security/pinHash';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { detectVirtualCamera } from '@/lib/security/virtualCamera';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type {
  AttendanceLog,
  AttendanceSubmitResult,
  EmployeePublic,
} from '@/types/attendance';

const submitFieldsSchema = z.object({
  sessionToken: z.string().uuid('Token sesi kamera tidak valid.'),
  employeeId: z.string().uuid('ID anggota tidak valid.'),
  actionType: z.enum(['check_in', 'check_out'], {
    error: 'Jenis absensi harus check_in atau check_out.',
  }),
  latitude: z.coerce
    .number({ error: 'Koordinat lintang GPS tidak valid.' })
    .min(-90)
    .max(90),
  longitude: z.coerce
    .number({ error: 'Koordinat bujur GPS tidak valid.' })
    .min(-180)
    .max(180),
  gpsAccuracy: z.coerce.number().min(0).max(50_000).optional(),
  deviceHash: z.string().trim().min(6).max(128).optional(),
  cameraLabel: z.string().trim().max(255).optional(),
  pin: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'PIN harus 4 digit angka.')
    .optional(),
});

function mergeAnomalyNotes(
  existingNote: string | null,
  newNotes: string[]
): string | null {
  const parts: string[] = [];
  if (existingNote && existingNote.trim().length > 0) {
    parts.push(existingNote.trim());
  }
  for (const item of newNotes) {
    if (item.trim().length > 0) {
      parts.push(item.trim());
    }
  }
  return parts.length > 0 ? parts.join(' | ') : null;
}

export async function POST(request: Request) {
  const startedAt = performance.now();

  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return apiError(
      'Konfigurasi Supabase belum diatur. Silakan tambahkan environment variables terlebih dahulu.',
      503
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(
    `submit:${ip}`,
    SUBMIT_RATE_LIMIT_MAX,
    RATE_LIMIT_WINDOW_MS
  );
  if (!rate.allowed) {
    metric('attendance.submitted', 1, { outcome: 'rate_limited' });
    return apiError(
      'Terlalu banyak percobaan pengiriman absensi. Tunggu 1 menit lalu coba lagi.',
      429,
      { 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError('Payload formulir absensi tidak valid.', 400);
  }

  const rawPin = formData.get('pin');
  const rawDeviceHash = formData.get('deviceHash');
  const rawCameraLabel = formData.get('cameraLabel');
  const rawGpsAccuracy = formData.get('gpsAccuracy');

  const parsed = submitFieldsSchema.safeParse({
    sessionToken: formData.get('sessionToken'),
    employeeId: formData.get('employeeId'),
    actionType: formData.get('actionType'),
    latitude: formData.get('latitude'),
    longitude: formData.get('longitude'),
    gpsAccuracy:
      typeof rawGpsAccuracy === 'string' && rawGpsAccuracy.length > 0
        ? rawGpsAccuracy
        : undefined,
    deviceHash:
      typeof rawDeviceHash === 'string' && rawDeviceHash.trim().length > 0
        ? rawDeviceHash
        : undefined,
    cameraLabel:
      typeof rawCameraLabel === 'string' && rawCameraLabel.trim().length > 0
        ? rawCameraLabel
        : undefined,
    pin:
      typeof rawPin === 'string' && rawPin.trim().length > 0
        ? rawPin
        : undefined,
  });

  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Data absensi tidak lengkap atau tidak valid.',
      400
    );
  }

  const {
    sessionToken,
    employeeId,
    actionType,
    latitude,
    longitude,
    gpsAccuracy,
    deviceHash,
    cameraLabel,
    pin,
  } = parsed.data;

  if (!isValidCoordinate(latitude, longitude)) {
    return apiError('Koordinat GPS tidak valid.', 400);
  }

  const photoEntry = formData.get('photo');
  if (!(photoEntry instanceof File)) {
    return apiError('Bukti foto live kamera wajib disertakan.', 400);
  }

  const photoBytes = new Uint8Array(await photoEntry.arrayBuffer());
  const imageValidation = validateUploadedImage(photoBytes, photoEntry.type);
  if (!imageValidation.valid) {
    return apiError(imageValidation.error, 400);
  }

  const adminClient = createAdminSupabaseClient();

  try {
    const now = new Date();
    const nowIso = now.toISOString();

    // 1. Konsumsi one-time session token secara atomik (anti-replay)
    const { data: consumedSession, error: sessionErr } = await adminClient
      .from('attendance_sessions')
      .update({ used_at: nowIso })
      .eq('token', sessionToken)
      .eq('employee_id', employeeId)
      .eq('action_type', actionType)
      .is('used_at', null)
      .gt('expires_at', nowIso)
      .select('token, created_at')
      .maybeSingle();

    if (sessionErr) {
      return apiError('Gagal memvalidasi sesi kamera.', 500);
    }

    if (!consumedSession) {
      metric('attendance.submitted', 1, {
        action: actionType,
        outcome: 'invalid_session',
      });
      return apiError(
        'Sesi kamera live tidak valid, sudah pernah digunakan, atau telah kedaluwarsa (60 detik). Silakan ulangi pengambilan foto.',
        403
      );
    }

    const sessionAgeMs =
      now.getTime() - new Date(consumedSession.created_at as string).getTime();
    if (!Number.isFinite(sessionAgeMs) || sessionAgeMs < MIN_SESSION_AGE_MS) {
      metric('attendance.submitted', 1, {
        action: actionType,
        outcome: 'too_fast',
      });
      return apiError(
        'Pengambilan foto live terlalu cepat atau tidak sah. Silakan ulangi proses absensi dari halaman resmi.',
        403
      );
    }

    // 2. Ambil data anggota & pengaturan aplikasi
    const [employeeResult, settings] = await Promise.all([
      adminClient
        .from('employees')
        .select('id, full_name, position, is_active, pin_hash')
        .eq('id', employeeId)
        .maybeSingle(),
      fetchAppSettings(),
    ]);

    if (employeeResult.error || !employeeResult.data) {
      return apiError('Anggota tidak ditemukan.', 404);
    }

    if (!employeeResult.data.is_active) {
      return apiError('Anggota sedang dinonaktifkan oleh Admin.', 403);
    }

    if (settings.require_pin) {
      const storedPinHash = employeeResult.data.pin_hash as string | null;
      if (!storedPinHash || !pin || !verifyPin(pin, storedPinHash)) {
        return apiError('PIN 4 digit tidak valid.', 403);
      }
    }

    // 3. Validasi ulang jarak GPS (Server-Side Geofencing)
    const distanceMeters = haversineDistanceMeters(
      latitude,
      longitude,
      settings.office_lat,
      settings.office_lng
    );

    if (distanceMeters > settings.radius_meters) {
      metric('attendance.submitted', 1, {
        action: actionType,
        outcome: 'out_of_radius',
      });
      return apiError(
        `Anda berada di luar area absensi (jarak ${distanceMeters}m dari batas ${settings.radius_meters}m). Mohon mendekat ke lokasi terlebih dahulu.`,
        403
      );
    }

    // 4. Hitung tanggal absensi berdasar timezone server/app_settings & cek anomali
    const { dateStr } = getLocalDateTimeParts(now, settings.timezone);
    const phaseTag = actionType === 'check_in' ? '[Masuk]' : '[Pulang]';
    const anomalyMessages: string[] = [];

    const virtualCam = detectVirtualCamera(cameraLabel);
    if (virtualCam.isVirtual) {
      anomalyMessages.push(
        `${phaseTag} Kamera virtual terdeteksi (${cameraLabel ?? virtualCam.matchedKeyword})`
      );
    }

    if (
      gpsAccuracy !== undefined &&
      gpsAccuracy > GPS_LOW_ACCURACY_THRESHOLD_METERS
    ) {
      anomalyMessages.push(
        `${phaseTag} Akurasi GPS rendah (±${Math.round(gpsAccuracy)}m)`
      );
    }

    if (deviceHash) {
      const { data: sharedDeviceRows } = await adminClient
        .from('attendance_logs')
        .select('employee_id')
        .eq('attendance_date', dateStr)
        .neq('employee_id', employeeId)
        .or(
          `check_in_device_hash.eq.${deviceHash},check_out_device_hash.eq.${deviceHash}`
        )
        .limit(1);

      if (sharedDeviceRows && sharedDeviceRows.length > 0) {
        anomalyMessages.push(
          `${phaseTag} Perangkat sama dipakai >1 nama hari ini`
        );
      }
    }

    const userAgent = request.headers.get('user-agent')?.slice(0, 500) ?? null;

    // 5. Cabang Absen Masuk vs Absen Pulang
    if (actionType === 'check_in') {
      const checkInEval = evaluateCheckInWindow(now, settings);
      if (!checkInEval.allowed) {
        return apiError(
          checkInEval.reason ?? 'Absen masuk tidak dibuka saat ini.',
          403
        );
      }

      const { data: existingLog } = await adminClient
        .from('attendance_logs')
        .select('id')
        .eq('employee_id', employeeId)
        .eq('attendance_date', dateStr)
        .maybeSingle();

      if (existingLog) {
        return apiError('Anda sudah melakukan absen masuk hari ini.', 409);
      }

      const photoPath = `${dateStr}/${employeeId}/check-in-${Date.now()}.${imageValidation.extension}`;
      const { error: uploadErr } = await adminClient.storage
        .from(STORAGE_BUCKET_NAME)
        .upload(photoPath, photoBytes, {
          contentType: imageValidation.mime,
          upsert: false,
        });

      if (uploadErr) {
        console.error('Upload check-in photo error:', uploadErr);
        return apiError('Gagal menyimpan foto absensi ke penyimpanan.', 500);
      }

      const { data: insertedRow, error: insertErr } = await adminClient
        .from('attendance_logs')
        .insert({
          employee_id: employeeId,
          attendance_date: dateStr,
          check_in_at: nowIso,
          check_in_photo_path: photoPath,
          status: checkInEval.status,
          check_in_latitude: latitude,
          check_in_longitude: longitude,
          check_in_gps_accuracy: gpsAccuracy ?? null,
          check_in_distance_meters: distanceMeters,
          check_in_device_hash: deviceHash ?? null,
          check_in_camera_label: cameraLabel ?? null,
          check_in_user_agent: userAgent,
          anomaly_note: mergeAnomalyNotes(null, anomalyMessages),
        })
        .select('*')
        .single();

      if (insertErr) {
        // Hapus foto orphan bila gagal insert (misal race condition unique constraint 23505)
        await adminClient.storage.from(STORAGE_BUCKET_NAME).remove([photoPath]);

        if (insertErr.code === '23505') {
          return apiError('Anda sudah melakukan absen masuk hari ini.', 409);
        }

        console.error('Insert attendance_logs error:', insertErr);
        return apiError('Gagal menyimpan data absen masuk.', 500);
      }

      const log = insertedRow as AttendanceLog;
      metric('attendance.submitted', 1, {
        action: 'check_in',
        outcome: 'success',
        status: checkInEval.status,
      });

      const result: AttendanceSubmitResult = {
        actionType: 'check_in',
        employee: {
          id: employeeResult.data.id as string,
          full_name: employeeResult.data.full_name as string,
          position: employeeResult.data.position as string,
        } satisfies EmployeePublic,
        log,
        workDurationMinutes: null,
        timezone: settings.timezone,
      };

      return apiOk(result, 201);
    }

    // === ABSEN PULANG (CHECK-OUT) ===
    const { data: existingLogData, error: fetchLogErr } = await adminClient
      .from('attendance_logs')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (fetchLogErr) {
      return apiError('Gagal memuat data absen masuk hari ini.', 500);
    }

    if (!existingLogData) {
      return apiError(
        'Anda belum melakukan absen masuk hari ini sehingga belum dapat absen pulang.',
        400
      );
    }

    const existingLog = existingLogData as AttendanceLog;

    if (existingLog.status === 'excused' || existingLog.status === 'sick') {
      return apiError(
        'Status Anda hari ini tercatat Izin/Sakit, tidak memerlukan absen pulang.',
        400
      );
    }

    if (existingLog.check_out_at) {
      return apiError('Anda sudah melakukan absen pulang hari ini.', 409);
    }

    const checkOutEval = evaluateCheckOutWindow(
      now,
      existingLog.check_in_at,
      settings
    );
    if (!checkOutEval.allowed) {
      return apiError(
        checkOutEval.reason ?? 'Absen pulang tidak dibuka saat ini.',
        403
      );
    }

    if (
      deviceHash &&
      existingLog.check_in_device_hash &&
      existingLog.check_in_device_hash !== deviceHash
    ) {
      anomalyMessages.push(
        '[Pulang] Perangkat berbeda dari perangkat saat absen masuk'
      );
    }

    const checkOutPhotoPath = `${dateStr}/${employeeId}/check-out-${Date.now()}.${imageValidation.extension}`;
    const { error: checkOutUploadErr } = await adminClient.storage
      .from(STORAGE_BUCKET_NAME)
      .upload(checkOutPhotoPath, photoBytes, {
        contentType: imageValidation.mime,
        upsert: false,
      });

    if (checkOutUploadErr) {
      console.error('Upload check-out photo error:', checkOutUploadErr);
      return apiError('Gagal menyimpan foto absen pulang ke penyimpanan.', 500);
    }

    const { data: updatedRow, error: updateErr } = await adminClient
      .from('attendance_logs')
      .update({
        check_out_at: nowIso,
        check_out_photo_path: checkOutPhotoPath,
        check_out_status: checkOutEval.status,
        check_out_latitude: latitude,
        check_out_longitude: longitude,
        check_out_gps_accuracy: gpsAccuracy ?? null,
        check_out_distance_meters: distanceMeters,
        check_out_device_hash: deviceHash ?? null,
        check_out_camera_label: cameraLabel ?? null,
        check_out_user_agent: userAgent,
        anomaly_note: mergeAnomalyNotes(
          existingLog.anomaly_note,
          anomalyMessages
        ),
      })
      .eq('id', existingLog.id)
      .is('check_out_at', null)
      .select('*')
      .maybeSingle();

    if (updateErr || !updatedRow) {
      await adminClient.storage
        .from(STORAGE_BUCKET_NAME)
        .remove([checkOutPhotoPath]);

      if (!updateErr && !updatedRow) {
        return apiError('Anda sudah melakukan absen pulang hari ini.', 409);
      }

      console.error('Update check-out attendance_logs error:', updateErr);
      return apiError('Gagal menyimpan data absen pulang.', 500);
    }

    const updatedLog = updatedRow as AttendanceLog;
    metric('attendance.submitted', 1, {
      action: 'check_out',
      outcome: 'success',
      status: checkOutEval.status,
    });

    const result: AttendanceSubmitResult = {
      actionType: 'check_out',
      employee: {
        id: employeeResult.data.id as string,
        full_name: employeeResult.data.full_name as string,
        position: employeeResult.data.position as string,
      } satisfies EmployeePublic,
      log: updatedLog,
      workDurationMinutes: calculateWorkDurationMinutes(
        updatedLog.check_in_at,
        updatedLog.check_out_at
      ),
      timezone: settings.timezone,
    };

    return apiOk(result, 200);
  } catch (err) {
    console.error('POST /api/attendance/submit error:', err);
    metric('attendance.submitted', 1, {
      action: actionType,
      outcome: 'error',
    });
    return apiError('Terjadi kesalahan saat menyimpan absensi.', 500);
  } finally {
    metric('attendance.duration_ms', performance.now() - startedAt, {
      action: actionType,
    });
  }
}
