import { after } from 'next/server';
import { z } from 'zod';
import { apiError, apiOk } from '@/lib/apiResponse';
import {
  keepsElapsedDateExclusions,
  keepsElapsedHolidays,
} from '@/lib/attendance/hrCalendar';
import { parseClockToSeconds } from '@/lib/attendance/policyConfig';
import {
  loadAttendancePolicy,
  loadAttendancePolicyWithVersion,
  saveAttendancePolicy,
} from '@/lib/attendance/policyStore';
import { ConfigVersionConflictError } from '@/lib/supabase/configDocumentStore';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isMissingOfficeIdColumnError } from '@/lib/supabase/employeeOfficeColumn';
import { loadPushSubscribers } from '@/lib/push/pushStore';
import { getLocalDateTimeParts } from '@/lib/date/timeHelper';
import { normalizeIndonesianTimezone } from '@/lib/date/timezoneHelper';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import { broadcastAttendanceChange } from '@/lib/realtime/broadcast';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';

const clockFieldSchema = z
  .string()
  .trim()
  .refine((v) => parseClockToSeconds(v) !== null, {
    message: 'Format jam harus HH:MM (contoh 08:30).',
  });

const officeLocationSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z
    .string()
    .trim()
    .min(2, 'Nama kantor minimal 2 karakter.')
    .max(80, 'Nama kantor maksimal 80 karakter.'),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusMeters: z.number().int().min(5).max(5000),
  enabled: z.boolean(),
  mapsUrl: z.string().trim().max(500).optional(),
});

const updateSettingsSchema = z
  .object({
    companyName: z
      .string()
      .trim()
      .min(2, 'Nama perusahaan minimal 2 karakter.')
      .max(80, 'Nama perusahaan maksimal 80 karakter.'),
    enforceSchedule: z.boolean(),
    lockCheckInWindow: z.boolean(),
    lateAfterTime: clockFieldSchema,
    lockCheckOutBeforeStart: z.boolean(),
    checkInStartTime: clockFieldSchema,
    checkInEndTime: clockFieldSchema,
    checkOutStartTime: clockFieldSchema,
    enforceGeofence: z.boolean(),
    maxGpsAccuracyMeters: z.number().int().min(0).max(5000),
    officeLocations: z
      .array(officeLocationSchema)
      .min(1, 'Minimal harus ada 1 titik lokasi kantor.')
      .max(20),
    holidays: z
      .array(
        z.object({
          date: z.iso.date('Tanggal libur tidak valid.'),
          name: z
            .string()
            .trim()
            .min(1, 'Nama hari libur wajib diisi.')
            .max(80, 'Nama hari libur maksimal 80 karakter.'),
        })
      )
      .refine((list) => new Set(list.map((h) => h.date)).size === list.length,
        'Tanggal libur tidak boleh berulang.')
      .optional(),
    useNationalHolidays: z.boolean().optional(),
    includeCutiBersama: z.boolean().optional(),
    excludedNationalHolidayDates: z
      .array(z.iso.date('Tanggal pengecualian libur tidak valid.'))
      .refine(
        (list) => new Set(list).size === list.length,
        'Tanggal pengecualian libur tidak boleh berulang.'
      )
      .optional(),
    webPushEnabled: z.boolean(),
    morningReminderTime: clockFieldSchema,
    eveningReminderTime: clockFieldSchema,
    photoRetentionDays: z
      .number()
      .refine((v) => [0, 30, 60, 90, 180].includes(v), {
        message: 'Retensi foto harus 0, 30, 60, 90, atau 180 hari.',
      }),
    expectedUpdatedAt: z.string().trim().max(64).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.lockCheckInWindow) {
      const startSec = parseClockToSeconds(val.checkInStartTime) ?? 0;
      const endSec = parseClockToSeconds(val.checkInEndTime) ?? 0;
      const outSec = parseClockToSeconds(val.checkOutStartTime) ?? 0;

      if (endSec <= startSec) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Jam selesai absen masuk harus lebih besar dari jam mulai.',
          path: ['checkInEndTime'],
        });
      }
      if (val.lockCheckOutBeforeStart && outSec <= endSec) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'Jam absen pulang harus lebih besar dari jam selesai absen masuk.',
          path: ['checkOutStartTime'],
        });
      }
    }
  });

async function hrToday() {
  const settings = await fetchAppSettings();
  return getLocalDateTimeParts(
    new Date(), normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar'
  ).dateStr;
}

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      { 'Cache-Control': 'private, no-store' }
    );
  }

  const auth = await requireAdmin({ strict: true });
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const [policy, subscribersResult, calendarToday] = await Promise.all([
      loadAttendancePolicy({ strictRead: true }),
      loadPushSubscribers()
        .then((list) => ({ count: list.length, unavailable: false }))
        .catch((pushErr) => {
          console.warn('[admin/settings] push subscribers unavailable:', pushErr);
          return { count: 0, unavailable: true };
        }),
      hrToday(),
    ]);
    return apiOk(
      {
        policy,
        subscriberCount: subscribersResult.count,
        pushSubscribersUnavailable: subscribersResult.unavailable,
        calendarToday,
      },
      200,
      {
        'Cache-Control': 'private, no-store',
      }
    );
  } catch (err) {
    console.error('GET /api/admin/settings error:', err);
    return apiError('Gagal memuat pengaturan aplikasi.', 500);
  }
}

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function PUT(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  const auth = await requireAdmin({ strict: true });
  if (!auth.authorized) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Format permintaan tidak valid.', 400, NO_STORE);
  }

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Pengaturan tidak valid.',
      400,
      NO_STORE
    );
  }

  try {
    const [{ policy: current, version: expectedVersion }, calendarToday] =
      await Promise.all([
        loadAttendancePolicyWithVersion({ strictRead: true }),
        hrToday(),
      ]);
    if (
      parsed.data.expectedUpdatedAt &&
      current.updatedAt &&
      parsed.data.expectedUpdatedAt !== current.updatedAt
    ) {
      return apiError(
        'Pengaturan baru saja diubah di tab atau perangkat lain. Muat ulang data terbaru sebelum menyimpan.',
        409,
        NO_STORE
      );
    }
    if (parsed.data.holidays) {
      if (!keepsElapsedHolidays(current.holidays, parsed.data.holidays, calendarToday)) {
        return apiError('Hari libur sebelum hari ini tidak dapat ditambah, diubah, atau dihapus.', 409);
      }
      if (parsed.data.holidays.filter((h) => h.date >= calendarToday).length > 60) {
        return apiError('Maksimal 60 hari libur yang belum berlalu.', 400);
      }
    }
    if (parsed.data.excludedNationalHolidayDates) {
      if (
        !keepsElapsedDateExclusions(
          current.excludedNationalHolidayDates,
          parsed.data.excludedNationalHolidayDates,
          calendarToday
        )
      ) {
        return apiError(
          'Pengecualian hari libur sebelum hari ini tidak dapat diubah.',
          409
        );
      }
      if (
        parsed.data.excludedNationalHolidayDates.filter((d) => d >= calendarToday)
          .length > 60
      ) {
        return apiError(
          'Maksimal 60 pengecualian hari libur yang belum berlalu.',
          400
        );
      }
    }
    const removedOfficeIds = current.officeLocations
      .map((o) => o.id)
      .filter((id) => !parsed.data.officeLocations.some((next) => next.id === id));

    const saved = await saveAttendancePolicy(
      {
        ...parsed.data,
        holidays: parsed.data.holidays ?? current.holidays,
        useNationalHolidays:
          parsed.data.useNationalHolidays ?? current.useNationalHolidays,
        includeCutiBersama:
          parsed.data.includeCutiBersama ?? current.includeCutiBersama,
        excludedNationalHolidayDates:
          parsed.data.excludedNationalHolidayDates ??
          current.excludedNationalHolidayDates,
        geofenceExemptEmployeeIds: current.geofenceExemptEmployeeIds,
        lastMorningPushDate: current.lastMorningPushDate,
        lastEveningPushDate: current.lastEveningPushDate,
        updatedAt: '',
      },
      { expectedVersion }
    );

    if (removedOfficeIds.length > 0) {
      try {
        const adminClient = createAdminSupabaseClient();
        const orphanCleanup = await adminClient
          .from('employees')
          .update({ office_id: null })
          .in('office_id', removedOfficeIds);
        if (orphanCleanup.error && !isMissingOfficeIdColumnError(orphanCleanup.error)) {
          console.warn('[admin/settings] cleanup orphan office_id failed:', orphanCleanup.error);
        }
      } catch (cleanupErr) {
        console.warn('[admin/settings] cleanup orphan office_id exception:', cleanupErr);
      }
    }

    after(() => broadcastAttendanceChange({ date: '', source: 'employee' }));
    return apiOk({ policy: saved }, 200, NO_STORE);
  } catch (err) {
    if (err instanceof ConfigVersionConflictError) {
      return apiError(err.message, 409, NO_STORE);
    }
    console.error('PUT /api/admin/settings error:', err);
    return apiError('Gagal menyimpan pengaturan.', 500, NO_STORE);
  }
}
