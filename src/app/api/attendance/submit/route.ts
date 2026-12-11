import { after } from 'next/server';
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
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
  validateCompleteFullNameInput,
  validateEmployeePositionInput,
} from '@/lib/attendance/personName';
import { invalidateFirstAttendanceCache } from '@/lib/attendance/monthlyRecapServer';
import {
  loadAttendancePolicy,
  toPublicGeofencePolicy,
} from '@/lib/attendance/policyStore';
import {
  evaluateAttendanceScheduleWindow,
  evaluateCheckInLateness,
} from '@/lib/attendance/scheduleWindow';
import {
  MAX_PHOTO_SIZE_BYTES,
  MIN_SESSION_AGE_MS,
  RATE_LIMIT_WINDOW_MS,
  SIGNED_URL_TTL_SECONDS,
  STORAGE_BUCKET_NAME,
  SUBMIT_RATE_LIMIT_MAX,
} from '@/lib/constants';
import {
  calculateWorkDurationMinutes,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import { resolveIndonesianTimezone } from '@/lib/date/timezoneHelper';
import {
  formatDecimalToDms,
  isValidCoordinate,
} from '@/lib/geo/formatCoords';
import {
  calculateDistanceMeters,
  evaluateGeofence,
} from '@/lib/geo/geofence';
import { reverseGeocodeLocation } from '@/lib/geo/reverseGeocode';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import {
  buildStoredDeviceToken,
  extractBoundDeviceToken,
  formatBoundDeviceToken,
  getDeviceCookieFromRequest,
  hasOtherEmployeeDeviceConflict,
  hasOtherEmployeePermanentDeviceConflict,
  isSameDeviceToken,
  matchesBoundDevice,
  normalizeClientDeviceHash,
} from '@/lib/security/deviceBinding';
import { validateUploadedImage } from '@/lib/security/imageValidator';
import { isSameOriginRequest } from '@/lib/security/originCheck';
import { checkRateLimit } from '@/lib/security/rateLimit';
import {
  hashCookieForProof,
  MAX_SESSION_TO_SUBMIT_JUMP_METERS,
  verifySessionProof,
} from '@/lib/security/signedProofs';
import { detectVirtualCamera } from '@/lib/security/virtualCamera';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { findEmployeeByNormalizedName } from '@/lib/supabase/employeeLookup';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import type {
  AttendanceLog,
  AttendanceSubmitResult,
  EmployeePublic,
  PublicTodayLogSummary,
} from '@/types/attendance';

// Batas ukuran body multipart: foto maksimum + ruang untuk field formulir lain.
const MAX_SUBMIT_BODY_BYTES = MAX_PHOTO_SIZE_BYTES + 64 * 1024;

// Pemanggil endpoint ini anonim, jadi respons hanya memuat ringkasan publik,
// bukan baris attendance_logs mentah (GPS, sidik perangkat, catatan admin).
function toPublicLogSummary(
  log: AttendanceLog,
  lateness?: { isLate: boolean; lateMinutes: number }
): PublicTodayLogSummary {
  return {
    id: log.id,
    attendance_date: log.attendance_date,
    check_in_at: log.check_in_at,
    check_out_at: log.check_out_at,
    is_check_out_only: isCheckOutOnlyLog(log),
    status: log.status,
    is_late: lateness?.isLate ?? log.status === 'late',
    late_minutes: lateness?.lateMinutes ?? log.check_in_late_minutes ?? null,
    check_in_timezone: null,
    check_out_timezone: null,
  };
}

// Label kamera berasal dari klien; buang karakter pemisah/penanda catatan
// agar tidak bisa menyisipkan penanda status ke anomaly_note.
function sanitizeNoteFragment(value: string): string {
  return value.replace(/[|[\]]/g, ' ').replace(/\s+/g, ' ').trim();
}

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const submitFieldsSchema = z.object({
  sessionToken: z.string().uuid('Token sesi kamera tidak valid.'),
  sessionProof: z
    .string({ error: 'Bukti sesi perangkat tidak valid.' })
    .trim()
    .min(20, 'Bukti sesi perangkat tidak valid.')
    .max(2048),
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
  deviceHash: z
    .string({ error: 'Identitas perangkat tidak valid.' })
    .trim()
    .min(12, 'Identitas perangkat tidak valid.')
    .max(128),
  fullName: z.string().trim().max(120).optional(),
  position: z.string().trim().max(120).optional(),
  cameraLabel: z.string().trim().max(255).optional(),
  clientTimezone: z.string().trim().max(64).optional(),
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

  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_SUBMIT_BODY_BYTES) {
    return apiError('Ukuran data absensi terlalu besar.', 413);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError('Payload formulir absensi tidak valid.', 400);
  }

  const rawDeviceHash = formData.get('deviceHash');
  const rawFullName = formData.get('fullName');
  const rawPosition = formData.get('position');
  const rawCameraLabel = formData.get('cameraLabel');
  const rawGpsAccuracy = formData.get('gpsAccuracy');
  const rawClientTimezone = formData.get('clientTimezone');

  const parsed = submitFieldsSchema.safeParse({
    sessionToken: formData.get('sessionToken'),
    sessionProof: formData.get('sessionProof'),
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
    fullName:
      typeof rawFullName === 'string' && rawFullName.trim().length > 0
        ? rawFullName
        : undefined,
    position:
      typeof rawPosition === 'string' && rawPosition.trim().length > 0
        ? rawPosition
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
    sessionProof,
    employeeId,
    actionType,
    latitude,
    longitude,
    gpsAccuracy,
    deviceHash,
    fullName: submittedFullName,
    position: submittedPosition,
    cameraLabel,
    clientTimezone,
  } = parsed.data;

  if (!isValidCoordinate(latitude, longitude)) {
    return apiError('Koordinat GPS tidak valid.', 400);
  }

  const normalizedDeviceHash = normalizeClientDeviceHash(deviceHash);
  if (!normalizedDeviceHash) {
    return apiError('Identitas perangkat tidak valid.', 400);
  }
  const cookieId = getDeviceCookieFromRequest(request);
  const storedDeviceToken = buildStoredDeviceToken(
    normalizedDeviceHash,
    cookieId
  );

  const verifiedProof = verifySessionProof(sessionProof, {
    token: sessionToken,
    employeeId,
    actionType,
    deviceHash: normalizedDeviceHash,
    cookieHash: hashCookieForProof(cookieId),
  });
  if (!verifiedProof) {
    return apiError(
      'Bukti sesi perangkat tidak valid atau tidak cocok dengan perangkat ini. Silakan ulangi pengambilan foto.',
      403,
      NO_STORE
    );
  }

  if (
    calculateDistanceMeters(
      verifiedProof.lat,
      verifiedProof.lng,
      latitude,
      longitude
    ) > MAX_SESSION_TO_SUBMIT_JUMP_METERS
  ) {
    return apiError(
      'Lokasi GPS berubah terlalu drastis saat pengambilan foto. Pastikan GPS stabil lalu ulangi.',
      403,
      NO_STORE
    );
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

    const sessionCreatedAt = new Date(consumedSession.created_at as string);
    const sessionAgeMs = now.getTime() - sessionCreatedAt.getTime();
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
    const [employeeResult, settings, policy] = await Promise.all([
      adminClient
        .from('employees')
        .select('id, full_name, position, is_active, pin_hash')
        .eq('id', employeeId)
        .maybeSingle(),
      fetchAppSettings(),
      loadAttendancePolicy(),
    ]);

    if (employeeResult.error || !employeeResult.data) {
      return apiError('Anggota tidak ditemukan.', 404, NO_STORE);
    }

    if (!employeeResult.data.is_active) {
      return apiError('Anggota sedang dinonaktifkan oleh Admin.', 403, NO_STORE);
    }

    const dbPinHash =
      (employeeResult.data as { pin_hash?: string | null }).pin_hash ?? null;
    if (
      extractBoundDeviceToken(dbPinHash) &&
      !matchesBoundDevice(dbPinHash, normalizedDeviceHash, cookieId)
    ) {
      return apiError(
        'Nama ini sudah terhubung dengan perangkat lain. Jika Anda ganti HP/browser, hubungi Admin untuk reset perangkat.',
        403,
        NO_STORE
      );
    }

    if (
      await hasOtherEmployeePermanentDeviceConflict(
        adminClient,
        employeeId,
        normalizedDeviceHash,
        cookieId
      )
    ) {
      return apiError(
        'Perangkat ini sudah terhubung dengan akun karyawan lain. Satu perangkat hanya dapat digunakan oleh 1 karyawan.',
        403,
        NO_STORE
      );
    }

    const dbFullName = employeeResult.data.full_name as string;
    const dbPosition = employeeResult.data.position as string;
    const needsPosition = isEmployeePositionUnset(dbPosition);
    const needsFullName = needsEmployeeFullNameInput(dbFullName, dbPosition);
    const profileUpdates: { full_name?: string; position?: string } = {};

    if (needsPosition) {
      const posCheck = validateEmployeePositionInput(submittedPosition ?? '');
      if (!posCheck.valid) {
        return apiError(posCheck.error, 400);
      }
      profileUpdates.position = posCheck.value;
    }

    if (needsFullName) {
      const nameCheck = validateCompleteFullNameInput(
        submittedFullName ?? ''
      );
      if (!nameCheck.valid) {
        return apiError(nameCheck.error, 400);
      }
      const dup = await findEmployeeByNormalizedName(
        adminClient,
        nameCheck.value
      );
      if (dup.error) {
        return apiError('Gagal memeriksa data anggota.', 500);
      }
      if (dup.data && dup.data.id !== employeeId) {
        return apiError(
          `Nama "${dup.data.full_name}" sudah terdaftar untuk anggota lain. Periksa kembali nama Anda.`,
          409
        );
      }
      profileUpdates.full_name = nameCheck.value;
    }

    // 3. Resolusi zona waktu lokal per koordinat GPS + validasi jam absensi ketat
    const effectiveTimezone = resolveIndonesianTimezone({
      latitude,
      longitude,
      clientTimezone,
      fallbackTimezone: settings.timezone,
    });

    const allowCheckInSubmitGrace =
      actionType === 'check_in' &&
      evaluateAttendanceScheduleWindow(
        sessionCreatedAt,
        'check_in',
        effectiveTimezone,
        { policy }
      ).allowed;
    const scheduleEval = evaluateAttendanceScheduleWindow(
      now,
      actionType,
      effectiveTimezone,
      { allowCheckInSubmitGrace, policy }
    );
    if (!scheduleEval.allowed) {
      return apiError(
        scheduleEval.reason ?? 'Di luar jam absensi yang ditentukan.',
        403
      );
    }

    // 3b. Validasi geofencing lokasi kantor di server untuk seluruh anggota
    const geoEval = evaluateGeofence({
      latitude,
      longitude,
      gpsAccuracy,
      policy: toPublicGeofencePolicy(policy),
      isExempt: false,
    });
    if (!geoEval.allowed) {
      return apiError(
        geoEval.reason ?? 'Anda berada di luar jangkauan lokasi kantor.',
        403
      );
    }

    const dmsCoords = formatDecimalToDms(latitude, longitude);
    const matchedOfficeName = geoEval.matchedOffice?.name ?? null;
    const matchedDistanceLabel =
      geoEval.matchedOffice && geoEval.distanceMeters !== null
        ? `${geoEval.matchedOffice.name} (${geoEval.distanceMeters} m)`
        : null;
    const locationPromise = matchedDistanceLabel
      ? Promise.resolve(matchedDistanceLabel)
      : reverseGeocodeLocation(latitude, longitude);

    // 4. Hitung tanggal absensi berdasar zona waktu lokal & cek anomali
    const { dateStr } = getLocalDateTimeParts(now, effectiveTimezone);
    const phaseTag = actionType === 'check_in' ? '[Masuk]' : '[Pulang]';
    const anomalyMessages: string[] = [];

    const virtualCam = detectVirtualCamera(cameraLabel);
    if (virtualCam.isVirtual) {
      anomalyMessages.push(
        `${phaseTag} Kamera virtual terdeteksi (${sanitizeNoteFragment(cameraLabel ?? virtualCam.matchedKeyword ?? '')})`
      );
    }

    if (
      policy.enforceGeofence &&
      gpsAccuracy !== undefined &&
      gpsAccuracy <= 1
    ) {
      anomalyMessages.push(
        `${phaseTag} Akurasi GPS terlalu persis (≤1m, perlu verifikasi foto)`
      );
    }

    const deviceUsedByOther = policy.enforceSingleDevicePerDay
      ? await hasOtherEmployeeDeviceConflict(
          adminClient,
          dateStr,
          employeeId,
          normalizedDeviceHash,
          cookieId
        )
      : false;
    if (deviceUsedByOther) {
      return apiError(
        'Perangkat ini sudah digunakan untuk absensi anggota lain hari ini. Satu perangkat hanya dapat digunakan oleh 1 anggota per hari untuk mencegah titip absen.',
        403
      );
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

    const employeePublic: EmployeePublic = {
      id: employeeResult.data.id as string,
      full_name: dbFullName,
      position: dbPosition,
      geofence_exempt: false,
      needs_position: needsPosition,
      needs_full_name: needsFullName,
      bound_device: Boolean(extractBoundDeviceToken(dbPinHash)),
      bound_to_other_device: false,
    };

    const applyEmployeeProfileUpdate = async (): Promise<EmployeePublic> => {
      const updates: {
        full_name?: string;
        position?: string;
        pin_hash?: string;
      } = { ...profileUpdates };

      const shouldBindInitial = !extractBoundDeviceToken(dbPinHash);
      const shouldRefreshBinding =
        !shouldBindInitial &&
        matchesBoundDevice(dbPinHash, normalizedDeviceHash, cookieId);
      if (shouldBindInitial || shouldRefreshBinding) {
        updates.pin_hash = formatBoundDeviceToken(storedDeviceToken);
      }

      if (Object.keys(updates).length === 0) {
        return employeePublic;
      }

      try {
        let query = adminClient
          .from('employees')
          .update(updates)
          .eq('id', employeeId);
        if (profileUpdates.position !== undefined) {
          query = query.eq('position', dbPosition);
        }
        if (shouldBindInitial) {
          query =
            dbPinHash === null
              ? query.is('pin_hash', null)
              : query.eq('pin_hash', dbPinHash);
        }

        const { data: updatedEmp, error: updateEmpErr } = await query
          .select('id, full_name, position, pin_hash')
          .maybeSingle();

        if (updateEmpErr) {
          console.error('Update employee self-input/device binding error:', updateEmpErr);
          return employeePublic;
        }

        if (updatedEmp) {
          const nextName = updatedEmp.full_name as string;
          const nextPos = updatedEmp.position as string;
          const nextPin = (updatedEmp as { pin_hash?: string | null }).pin_hash;
          return {
            id: updatedEmp.id as string,
            full_name: nextName,
            position: nextPos,
            geofence_exempt: false,
            needs_position: isEmployeePositionUnset(nextPos),
            needs_full_name: needsEmployeeFullNameInput(nextName, nextPos),
            bound_device: Boolean(extractBoundDeviceToken(nextPin)),
            bound_to_other_device: false,
          };
        }

        const { data: freshEmp } = await adminClient
          .from('employees')
          .select('id, full_name, position, pin_hash')
          .eq('id', employeeId)
          .maybeSingle();

        if (freshEmp) {
          const nextName = freshEmp.full_name as string;
          const nextPos = freshEmp.position as string;
          const nextPin = (freshEmp as { pin_hash?: string | null }).pin_hash;
          return {
            id: freshEmp.id as string,
            full_name: nextName,
            position: nextPos,
            geofence_exempt: false,
            needs_position: isEmployeePositionUnset(nextPos),
            needs_full_name: needsEmployeeFullNameInput(nextName, nextPos),
            bound_device: Boolean(extractBoundDeviceToken(nextPin)),
            bound_to_other_device: false,
          };
        }
      } catch (profileErr) {
        console.error('Unexpected employee self-input/device binding error:', profileErr);
      }

      return employeePublic;
    };

    const checkInLateness = evaluateCheckInLateness(
      now,
      effectiveTimezone,
      policy.lateAfterTime
    );
    const computedCheckInStatus = checkInLateness.isLate ? 'late' : 'present';

    // 5A. Cabang ABSEN MASUK
    if (actionType === 'check_in') {
      if (hasActualCheckIn(existingLog)) {
        return apiError('Anda sudah melakukan absen masuk hari ini.', 409);
      }

      if (
        policy.enforceSingleDevicePerDay &&
        existingLog &&
        isCheckOutOnlyLog(existingLog) &&
        existingLog.check_out_device_hash &&
        !isSameDeviceToken(
          existingLog.check_out_device_hash,
          normalizedDeviceHash,
          cookieId
        )
      ) {
        return apiError(
          'Absen masuk ditolak. Anda harus menggunakan perangkat dan browser yang sama dengan saat absen pulang hari ini.',
          403
        );
      }

      const photoPath = `${dateStr}/${employeeId}/check-in-${Date.now()}.${imageValidation.extension}`;
      const [{ error: uploadErr }, locationName] = await Promise.all([
        adminClient.storage
          .from(STORAGE_BUCKET_NAME)
          .upload(photoPath, photoBytes, {
            contentType: imageValidation.mime,
            cacheControl: String(SIGNED_URL_TTL_SECONDS),
            upsert: false,
          }),
        locationPromise,
      ]);

      if (uploadErr) {
        console.error('Upload check-in photo error:', uploadErr);
        return apiError('Gagal menyimpan foto absensi ke penyimpanan.', 500);
      }

      // Kasus khusus: sebelumnya sudah Pulang Saja, kini melengkapi Absen Masuk di baris yang sama
      if (existingLog && isCheckOutOnlyLog(existingLog)) {
        anomalyMessages.push('[Masuk] Absen masuk dicatat setelah absen pulang');

        const cleanedExistingNote =
          existingLog.anomaly_note
            ?.split(' | ')
            .filter((part) => part && !part.includes(CHECK_OUT_ONLY_MARKER))
            .join(' | ') ?? null;

        const { data: updatedRow, error: updateErr } = await adminClient
          .from('attendance_logs')
          .update({
            check_in_at: nowIso,
            check_in_late_after: policy.lateAfterTime,
            check_in_late_minutes: checkInLateness.lateMinutes,
            check_in_photo_path: photoPath,
            status: computedCheckInStatus,
            check_in_latitude: latitude,
            check_in_longitude: longitude,
            check_in_gps_accuracy: gpsAccuracy ?? null,
            check_in_distance_meters: geoEval.distanceMeters,
            check_in_device_hash: storedDeviceToken,
            check_in_camera_label: cameraLabel ?? null,
            check_in_user_agent: userAgent,
            anomaly_note: mergeAnomalyNotes(
              cleanedExistingNote,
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
        const resolvedEmployee = await applyEmployeeProfileUpdate();
        metric('attendance.submitted', 1, {
          action: 'check_in',
          outcome: 'success',
          status: computedCheckInStatus,
        });
        after(() =>
          broadcastAttendanceChange({ date: dateStr, source: 'check_in' })
        );

        return apiOk(
          {
            actionType: 'check_in',
            employee: resolvedEmployee,
            log: toPublicLogSummary(mergedLog, checkInLateness),
            locationName,
            matchedOfficeName,
            dmsCoords,
            workDurationMinutes: calculateWorkDurationMinutes(
              mergedLog.check_in_at,
              mergedLog.check_out_at
            ),
            timezone: effectiveTimezone,
          } satisfies AttendanceSubmitResult,
          200,
          NO_STORE
        );
      }

      const { data: insertedRow, error: insertErr } = await adminClient
        .from('attendance_logs')
        .insert({
          employee_id: employeeId,
          attendance_date: dateStr,
          check_in_at: nowIso,
          check_in_late_after: policy.lateAfterTime,
          check_in_late_minutes: checkInLateness.lateMinutes,
          check_in_photo_path: photoPath,
          status: computedCheckInStatus,
          check_in_latitude: latitude,
          check_in_longitude: longitude,
          check_in_gps_accuracy: gpsAccuracy ?? null,
          check_in_distance_meters: geoEval.distanceMeters,
          check_in_device_hash: storedDeviceToken,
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
      invalidateFirstAttendanceCache();
      const resolvedEmployee = await applyEmployeeProfileUpdate();
      metric('attendance.submitted', 1, {
        action: 'check_in',
        outcome: 'success',
        status: computedCheckInStatus,
      });
      after(() =>
        broadcastAttendanceChange({ date: dateStr, source: 'check_in' })
      );

      return apiOk(
        {
          actionType: 'check_in',
          employee: resolvedEmployee,
          log: toPublicLogSummary(log, checkInLateness),
          locationName,
          matchedOfficeName,
          dmsCoords,
          workDurationMinutes: null,
          timezone: effectiveTimezone,
        } satisfies AttendanceSubmitResult,
        201,
        NO_STORE
      );
    }

    // 5B. Cabang ABSEN PULANG
    if (hasActualCheckOut(existingLog)) {
      return apiError('Anda sudah melakukan absen pulang hari ini.', 409);
    }

    if (
      policy.enforceSingleDevicePerDay &&
      existingLog?.check_in_device_hash &&
      !isSameDeviceToken(
        existingLog.check_in_device_hash,
        normalizedDeviceHash,
        cookieId
      )
    ) {
      return apiError(
        'Absen pulang ditolak. Anda harus absen pulang menggunakan perangkat dan browser yang sama dengan saat absen masuk hari ini.',
        403
      );
    }

    const checkOutPhotoPath = `${dateStr}/${employeeId}/check-out-${Date.now()}.${imageValidation.extension}`;
    const [{ error: checkOutUploadErr }, locationName] = await Promise.all([
      adminClient.storage
        .from(STORAGE_BUCKET_NAME)
        .upload(checkOutPhotoPath, photoBytes, {
          contentType: imageValidation.mime,
          cacheControl: String(SIGNED_URL_TTL_SECONDS),
          upsert: false,
        }),
      locationPromise,
    ]);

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
          check_out_status: 'on_time',
          check_out_latitude: latitude,
          check_out_longitude: longitude,
          check_out_gps_accuracy: gpsAccuracy ?? null,
          check_out_distance_meters: geoEval.distanceMeters,
          check_out_device_hash: storedDeviceToken,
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
      invalidateFirstAttendanceCache();
      const resolvedEmployee = await applyEmployeeProfileUpdate();
      metric('attendance.submitted', 1, {
        action: 'check_out',
        outcome: 'success_without_check_in',
        status: 'on_time',
      });
      after(() =>
        broadcastAttendanceChange({ date: dateStr, source: 'check_out' })
      );

      return apiOk(
        {
          actionType: 'check_out',
          employee: resolvedEmployee,
          log: toPublicLogSummary(outOnlyLog),
          locationName,
          matchedOfficeName,
          dmsCoords,
          workDurationMinutes: null,
          timezone: effectiveTimezone,
        } satisfies AttendanceSubmitResult,
        201,
        NO_STORE
      );
    }

    // Jika sudah Absen Masuk -> perbarui baris yang sama agar menjadi Lengkap
    const { data: updatedRow, error: updateErr } = await adminClient
      .from('attendance_logs')
      .update({
        check_out_at: nowIso,
        check_out_photo_path: checkOutPhotoPath,
        check_out_status: 'on_time',
        check_out_latitude: latitude,
        check_out_longitude: longitude,
        check_out_gps_accuracy: gpsAccuracy ?? null,
        check_out_distance_meters: geoEval.distanceMeters,
        check_out_device_hash: storedDeviceToken,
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
    const resolvedEmployee = await applyEmployeeProfileUpdate();
    metric('attendance.submitted', 1, {
      action: 'check_out',
      outcome: 'success',
      status: 'on_time',
    });
    after(() =>
      broadcastAttendanceChange({ date: dateStr, source: 'check_out' })
    );

    return apiOk(
      {
        actionType: 'check_out',
        employee: resolvedEmployee,
        log: toPublicLogSummary(updatedLog),
        locationName,
        matchedOfficeName,
        dmsCoords,
        workDurationMinutes: calculateWorkDurationMinutes(
          updatedLog.check_in_at,
          updatedLog.check_out_at
        ),
        timezone: effectiveTimezone,
      } satisfies AttendanceSubmitResult,
      200,
      NO_STORE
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
