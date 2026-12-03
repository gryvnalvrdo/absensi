import { metric } from '@vercel/functions';
import { z } from 'zod';
import { apiError, apiOk, getClientIp } from '@/lib/apiResponse';
import {
  CHECK_OUT_ONLY_MARKER,
  hasActualCheckIn,
  hasActualCheckOut,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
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
import { resolveIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { formatDecimalToDms } from '@/lib/geo/formatCoords';
import { isValidCoordinate } from '@/lib/geo/haversine';
import { reverseGeocodeLocation } from '@/lib/geo/reverseGeocode';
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
  clientTimezone: z.string().trim().max(64).optional(),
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
  const rawClientTimezone = formData.get('clientTimezone');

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
    clientTimezone:
      typeof rawClientTimezone === 'string' &&
      rawClientTimezone.trim().length > 0
        ? rawClientTimezone
        : undefined,
    pin:
      typeof rawPin === 'string' && rawPin.trim().length > 0
        ? rawPin
        : undefined,
  });

  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ??
        'Data absensi tidak lengkap atau tidak valid.',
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
    clientTimezone,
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

    // 3. Resolusi zona waktu lokal (WIB/WITA/WIT) + nama lokasi & derajat DMS
    const effectiveTimezone = resolveIndonesianTimezone({
      latitude,
      longitude,
      clientTimezone,
      fallbackTimezone: settings.timezone,
    });
    const effectiveSettings = { ...settings, timezone: effectiveTimezone };

    const dmsCoords = formatDecimalToDms(latitude, longitude);
    const locationName = await reverseGeocodeLocation(latitude, longitude);

    // 4. Hitung tanggal absensi berdasar zona waktu lokal & cek anomali
    const { dateStr } = getLocalDateTimeParts(now, effectiveTimezone);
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

    const { data: existingLogData, error: fetchLogErr } = await adminClient
      .from('attendance_logs')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('attendance_date', dateStr)
      .maybeSingle();

    if (fetchLogErr) {
      return apiError('Gagal memuat status absensi hari ini.', 500);
    }

    const existingLog = (existingLogData as AttendanceLog | null) ?? null;

    if (
      existingLog &&
      (existingLog.status === 'excused' || existingLog.status === 'sick')
    ) {
      return apiError(
        'Status Anda hari ini tercatat Izin/Sakit oleh Admin.',
        400
      );
    }

    const employeePublic: EmployeePublic = {
      id: employeeResult.data.id as string,
      full_name: employeeResult.data.full_name as string,
      position: employeeResult.data.position as string,
    };

    // 5A. Cabang ABSEN MASUK
    if (actionType === 'check_in') {
      if (hasActualCheckIn(existingLog)) {
        return apiError('Anda sudah melakukan absen masuk hari ini.', 409);
      }

      const checkInEval = evaluateCheckInWindow(now, effectiveSettings);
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

      // Kasus khusus: sebelumnya sudah Pulang Saja, kini melengkapi Absen Masuk di baris yang sama
      if (existingLog && isCheckOutOnlyLog(existingLog)) {
        if (
          deviceHash &&
          existingLog.check_out_device_hash &&
          existingLog.check_out_device_hash !== deviceHash
        ) {
          anomalyMessages.push(
            '[Masuk] Perangkat berbeda dari perangkat saat absen pulang'
          );
        }
        anomalyMessages.push('[Masuk] Absen masuk dicatat setelah absen pulang');

        const { data: updatedRow, error: updateErr } = await adminClient
          .from('attendance_logs')
          .update({
            check_in_at: nowIso,
            check_in_photo_path: photoPath,
            status: checkInEval.status,
            check_in_latitude: latitude,
            check_in_longitude: longitude,
            check_in_gps_accuracy: gpsAccuracy ?? null,
            check_in_distance_meters: null,
            check_in_device_hash: deviceHash ?? null,
            check_in_camera_label: cameraLabel ?? null,
            check_in_user_agent: userAgent,
            anomaly_note: mergeAnomalyNotes(
              existingLog.anomaly_note,
              anomalyMessages
            ),
          })
          .eq('id', existingLog.id)
          .is('check_in_photo_path', null)
          .select('*')
          .maybeSingle();

        if (updateErr || !updatedRow) {
          await adminClient.storage
            .from(STORAGE_BUCKET_NAME)
            .remove([photoPath]);
          if (!updateErr && !updatedRow) {
            return apiError('Anda sudah melakukan absen masuk hari ini.', 409);
          }
          return apiError('Gagal menyimpan data absen masuk.', 500);
        }

        const mergedLog = updatedRow as AttendanceLog;
        metric('attendance.submitted', 1, {
          action: 'check_in',
          outcome: 'success',
          status: checkInEval.status,
        });

        return apiOk(
          {
            actionType: 'check_in',
            employee: employeePublic,
            log: mergedLog,
            locationName,
            dmsCoords,
            workDurationMinutes: calculateWorkDurationMinutes(
              mergedLog.check_in_at,
              mergedLog.check_out_at
            ),
            timezone: effectiveTimezone,
          } satisfies AttendanceSubmitResult,
          200
        );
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
          check_in_distance_meters: null,
          check_in_device_hash: deviceHash ?? null,
          check_in_camera_label: cameraLabel ?? null,
          check_in_user_agent: userAgent,
          anomaly_note: mergeAnomalyNotes(null, anomalyMessages),
        })
        .select('*')
        .single();

      if (insertErr) {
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

      return apiOk(
        {
          actionType: 'check_in',
          employee: employeePublic,
          log,
          locationName,
          dmsCoords,
          workDurationMinutes: null,
          timezone: effectiveTimezone,
        } satisfies AttendanceSubmitResult,
        201
      );
    }

    // 5B. Cabang ABSEN PULANG
    if (hasActualCheckOut(existingLog)) {
      return apiError('Anda sudah melakukan absen pulang hari ini.', 409);
    }

    const checkOutEval = evaluateCheckOutWindow(
      now,
      existingLog?.check_in_at ?? nowIso,
      effectiveSettings
    );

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

    // Jika belum pernah Absen Masuk hari ini -> buat 1 baris status Pulang Saja
    if (!existingLog) {
      anomalyMessages.push(
        `${CHECK_OUT_ONLY_MARKER} Absen pulang tanpa catatan absen masuk`
      );

      const { data: insertedOutRow, error: insertOutErr } = await adminClient
        .from('attendance_logs')
        .insert({
          employee_id: employeeId,
          attendance_date: dateStr,
          check_in_at: nowIso,
          check_in_photo_path: null,
          status: 'manual_admin',
          check_in_latitude: null,
          check_in_longitude: null,
          check_in_gps_accuracy: null,
          check_in_distance_meters: null,
          check_out_at: nowIso,
          check_out_photo_path: checkOutPhotoPath,
          check_out_status: checkOutEval.status,
          check_out_latitude: latitude,
          check_out_longitude: longitude,
          check_out_gps_accuracy: gpsAccuracy ?? null,
          check_out_distance_meters: null,
          check_out_device_hash: deviceHash ?? null,
          check_out_camera_label: cameraLabel ?? null,
          check_out_user_agent: userAgent,
          anomaly_note: mergeAnomalyNotes(null, anomalyMessages),
        })
        .select('*')
        .single();

      if (insertOutErr) {
        await adminClient.storage
          .from(STORAGE_BUCKET_NAME)
          .remove([checkOutPhotoPath]);

        if (insertOutErr.code === '23505') {
          return apiError('Anda sudah memiliki catatan absen pulang hari ini.', 409);
        }

        console.error('Insert check-out-only attendance_logs error:', insertOutErr);
        return apiError('Gagal menyimpan data absen pulang.', 500);
      }

      const outOnlyLog = insertedOutRow as AttendanceLog;
      metric('attendance.submitted', 1, {
        action: 'check_out',
        outcome: 'success_without_check_in',
        status: checkOutEval.status,
      });

      return apiOk(
        {
          actionType: 'check_out',
          employee: employeePublic,
          log: outOnlyLog,
          locationName,
          dmsCoords,
          workDurationMinutes: null,
          timezone: effectiveTimezone,
        } satisfies AttendanceSubmitResult,
        201
      );
    }

    // Jika sudah Absen Masuk -> perbarui baris yang sama agar menjadi Lengkap
    if (
      deviceHash &&
      existingLog.check_in_device_hash &&
      existingLog.check_in_device_hash !== deviceHash
    ) {
      anomalyMessages.push(
        '[Pulang] Perangkat berbeda dari perangkat saat absen masuk'
      );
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
        check_out_distance_meters: null,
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

    return apiOk(
      {
        actionType: 'check_out',
        employee: employeePublic,
        log: updatedLog,
        locationName,
        dmsCoords,
        workDurationMinutes: calculateWorkDurationMinutes(
          updatedLog.check_in_at,
          updatedLog.check_out_at
        ),
        timezone: effectiveTimezone,
      } satisfies AttendanceSubmitResult,
      200
    );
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
