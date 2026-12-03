import assert from 'node:assert/strict';
import test from 'node:test';
import { generateAttendanceCsv } from '../src/features/admin/utils/csvExporter';
import {
  CHECK_OUT_ONLY_MARKER,
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '../src/lib/attendance/dailyState';
import {
  calculateWorkDurationMinutes,
  evaluateCheckInWindow,
  evaluateCheckOutWindow,
  formatWorkDurationId,
  getLocalDateTimeParts,
} from '../src/lib/date/timeHelper';
import {
  inferIndonesianTimezoneFromCoords,
  normalizeIndonesianTimezone,
  resolveIndonesianTimezone,
} from '../src/lib/date/timezoneHelper';
import { formatDecimalToDms } from '../src/lib/geo/formatCoords';
import { haversineDistanceMeters, isValidCoordinate } from '../src/lib/geo/haversine';
import { validateUploadedImage } from '../src/lib/security/imageValidator';
import { hashPin, verifyPin } from '../src/lib/security/pinHash';
import { isSameOriginRequest } from '../src/lib/security/originCheck';
import { checkRateLimit, resetRateLimitStore } from '../src/lib/security/rateLimit';
import { detectVirtualCamera } from '../src/lib/security/virtualCamera';
import type { AttendanceLog } from '../src/types/attendance';

const sampleSettings = {
  open_time: '06:00:00',
  work_start_time: '08:00:00',
  late_tolerance_minutes: 15,
  checkout_open_time: '12:00:00',
  work_end_time: '17:00:00',
  close_time: '21:00:00',
  min_checkout_minutes: 15,
  timezone: 'Asia/Makassar',
};

test('haversineDistanceMeters calculates exact and radius distances', () => {
  assert.equal(
    haversineDistanceMeters(-5.147665, 119.432732, -5.147665, 119.432732),
    0
  );
  const nearby = haversineDistanceMeters(
    -5.147665,
    119.432732,
    -5.1481,
    119.432732
  );
  assert.ok(nearby > 40 && nearby < 60, `expected ~48m, got ${nearby}`);
  assert.equal(isValidCoordinate(-5.14, 119.43), true);
  assert.equal(isValidCoordinate(95, 119.43), false);
});

test('timeHelper evaluates check-in and check-out windows in WITA', () => {
  // 07:30 WITA (UTC+8) = 23:30 UTC previous day
  const morningOnTime = new Date('2026-12-02T23:30:00Z');
  assert.equal(getLocalDateTimeParts(morningOnTime, 'Asia/Makassar').dateStr, '2026-12-03');
  assert.deepEqual(evaluateCheckInWindow(morningOnTime, sampleSettings), {
    allowed: true,
    status: 'present',
  });

  // 08:20 WITA -> tetap present tanpa label terlambat
  const morningLate = new Date('2026-12-03T00:20:00Z');
  assert.deepEqual(evaluateCheckInWindow(morningLate, sampleSettings), {
    allowed: true,
    status: 'present',
  });

  // 05:30 WITA -> tetap diizinkan (fleksibel 24 jam) dengan status present
  const earlyMorning = new Date('2026-12-02T21:30:00Z');
  assert.deepEqual(evaluateCheckInWindow(earlyMorning, sampleSettings), {
    allowed: true,
    status: 'present',
  });

  // Check-out at 12:30 WITA -> tetap on_time tanpa label pulang awal
  const earlyCheckOut = new Date('2026-12-03T04:30:00Z');
  const earlyRes = evaluateCheckOutWindow(
    earlyCheckOut,
    '2026-12-03T00:00:00Z',
    sampleSettings
  );
  assert.equal(earlyRes.allowed, true);
  assert.equal(earlyRes.status, 'on_time');

  // Check-out at 17:05 WITA -> on_time
  const onTimeCheckOut = new Date('2026-12-03T09:05:00Z');
  const onTimeRes = evaluateCheckOutWindow(
    onTimeCheckOut,
    '2026-12-03T00:00:00Z',
    sampleSettings
  );
  assert.equal(onTimeRes.allowed, true);
  assert.equal(onTimeRes.status, 'on_time');

  // Check-out kapan saja tetap diizinkan (tanpa blokir jeda minimal)
  const quickOut = new Date('2026-12-03T04:10:00Z');
  const quickOutRes = evaluateCheckOutWindow(
    quickOut,
    '2026-12-03T04:00:00Z',
    sampleSettings
  );
  assert.equal(quickOutRes.allowed, true);

  // Work duration calculation
  const mins = calculateWorkDurationMinutes(
    '2026-12-03T00:00:00Z',
    '2026-12-03T08:30:00Z'
  );
  assert.equal(mins, 510);
  assert.equal(formatWorkDurationId(mins), '8 jam 30 menit');
});

test('imageValidator validates magic bytes and size limit', () => {
  const validWebp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  assert.deepEqual(validateUploadedImage(validWebp, 'image/webp'), {
    valid: true,
    mime: 'image/webp',
    extension: 'webp',
  });

  const validJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  assert.deepEqual(validateUploadedImage(validJpeg, 'image/jpeg'), {
    valid: true,
    mime: 'image/jpeg',
    extension: 'jpg',
  });

  const spoofedPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  assert.equal(validateUploadedImage(spoofedPng, 'image/jpeg').valid, false);
  assert.equal(validateUploadedImage(validWebp, 'image/png').valid, false);
});

test('detectVirtualCamera flags virtual camera labels', () => {
  assert.equal(detectVirtualCamera('OBS Virtual Camera').isVirtual, true);
  assert.equal(detectVirtualCamera('Snap Camera').isVirtual, true);
  assert.equal(detectVirtualCamera('Front Camera (0a1b:2c3d)').isVirtual, false);
});

test('pinHash hashes and verifies 4-digit PINs securely', () => {
  const hashed = hashPin('4829');
  assert.equal(verifyPin('4829', hashed), true);
  assert.equal(verifyPin('0000', hashed), false);
});

test('checkRateLimit enforces max requests per window', () => {
  resetRateLimitStore();
  const baseNow = 1_700_000_000_000;
  for (let i = 0; i < 3; i += 1) {
    assert.equal(checkRateLimit('ip:1.2.3.4', 3, 60_000, baseNow + i).allowed, true);
  }
  const blocked = checkRateLimit('ip:1.2.3.4', 3, 60_000, baseNow + 10);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
});

test('generateAttendanceCsv adds BOM and neutralizes formula injection', () => {
  const log: AttendanceLog = {
    id: 'log-1',
    employee_id: 'emp-1',
    attendance_date: '2026-12-03',
    check_in_at: '2026-12-03T00:00:00Z',
    check_in_photo_path: null,
    status: 'present',
    check_in_latitude: -5.14,
    check_in_longitude: 119.43,
    check_in_gps_accuracy: 10,
    check_in_distance_meters: 24,
    check_in_device_hash: 'abc',
    check_in_camera_label: 'Front Cam',
    check_in_user_agent: null,
    check_out_at: '2026-12-03T09:00:00Z',
    check_out_photo_path: null,
    check_out_status: 'on_time',
    check_out_latitude: -5.14,
    check_out_longitude: 119.43,
    check_out_gps_accuracy: 12,
    check_out_distance_meters: 19,
    check_out_device_hash: 'abc',
    check_out_camera_label: 'Front Cam',
    check_out_user_agent: null,
    anomaly_note: null,
    admin_note: '=CMD()',
    created_at: '2026-12-03T00:00:00Z',
    updated_at: '2026-12-03T09:00:00Z',
  };

  const csv = generateAttendanceCsv(
    [
      {
        log,
        employee: { id: 'emp-1', full_name: 'Budi, S.T.', position: 'Staf' },
        checkInLocationName: 'Jl. Pettarani, Makassar',
        checkOutLocationName: 'Jl. Pettarani, Makassar',
      },
    ],
    'Asia/Makassar'
  );

  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=CMD()"'));
  assert.ok(csv.includes('"Budi, S.T."'));
  assert.ok(csv.includes('"Jl. Pettarani, Makassar"'));
  assert.ok(csv.includes('5°08\'24.0""S, 119°25\'48.0""E'));
  assert.ok(csv.includes('"9 jam"'));
});

test('formatDecimalToDms converts coordinates to degrees-minutes-seconds', () => {
  assert.equal(
    formatDecimalToDms(-5.144638, 119.439016),
    '5°08\'40.7"S, 119°26\'20.5"E'
  );
  assert.equal(
    formatDecimalToDms(3.595196, -73.681),
    '3°35\'42.7"N, 73°40\'51.6"W'
  );
});

test('isSameOriginRequest allows same-origin and blocks cross-origin requests', () => {
  const sameOriginReq = new Request('https://absensi.vercel.app/api/attendance/submit', {
    method: 'POST',
    headers: {
      host: 'absensi.vercel.app',
      origin: 'https://absensi.vercel.app',
    },
  });
  assert.equal(isSameOriginRequest(sameOriginReq), true);

  const crossOriginReq = new Request('https://absensi.vercel.app/api/attendance/submit', {
    method: 'POST',
    headers: {
      host: 'absensi.vercel.app',
      origin: 'https://evil.example',
    },
  });
  assert.equal(isSameOriginRequest(crossOriginReq), false);
});

test('dailyState classifies all 6 daily outcomes accurately', () => {
  assert.equal(getDailyCompletionStatus(null), 'absent');
  assert.equal(
    getDailyCompletionStatus({
      status: 'excused',
      check_in_photo_path: null,
      check_in_latitude: null,
      check_out_at: null,
      anomaly_note: null,
    }),
    'excused'
  );
  assert.equal(
    getDailyCompletionStatus({
      status: 'sick',
      check_in_photo_path: null,
      check_in_latitude: null,
      check_out_at: null,
      anomaly_note: null,
    }),
    'sick'
  );
  assert.equal(
    getDailyCompletionStatus({
      status: 'present',
      check_in_photo_path: 'in.webp',
      check_in_latitude: -5.14,
      check_out_at: null,
      anomaly_note: null,
    }),
    'check_in_only'
  );
  assert.equal(
    getDailyCompletionStatus({
      status: 'present',
      check_in_photo_path: 'in.webp',
      check_in_latitude: -5.14,
      check_out_at: '2026-12-03T09:00:00Z',
      anomaly_note: null,
    }),
    'complete'
  );

  const checkOutOnlyRow = {
    status: 'manual_admin' as const,
    check_in_photo_path: null,
    check_in_latitude: null,
    check_out_at: '2026-12-03T09:00:00Z',
    anomaly_note: `${CHECK_OUT_ONLY_MARKER} Absen pulang tanpa catatan absen masuk`,
  };
  assert.equal(isCheckOutOnlyLog(checkOutOnlyRow), true);
  assert.equal(getDailyCompletionStatus(checkOutOnlyRow), 'check_out_only');
});

test('timezoneHelper infers and resolves WIB, WITA, and WIT accurately', () => {
  assert.equal(normalizeIndonesianTimezone('Asia/Pontianak'), 'Asia/Jakarta');
  assert.equal(normalizeIndonesianTimezone('Asia/Ujung_Pandang'), 'Asia/Makassar');
  assert.equal(normalizeIndonesianTimezone('Asia/Jayapura'), 'Asia/Jayapura');

  // Jakarta (WIB), Makassar (WITA), Jayapura (WIT)
  assert.equal(inferIndonesianTimezoneFromCoords(-6.2, 106.8), 'Asia/Jakarta');
  assert.equal(inferIndonesianTimezoneFromCoords(-5.14, 119.43), 'Asia/Makassar');
  assert.equal(inferIndonesianTimezoneFromCoords(-2.53, 140.71), 'Asia/Jayapura');

  assert.equal(
    resolveIndonesianTimezone({
      latitude: -2.53,
      longitude: 140.71,
      clientTimezone: 'Asia/Makassar',
      fallbackTimezone: 'Asia/Jakarta',
    }),
    'Asia/Jayapura'
  );
  assert.equal(
    resolveIndonesianTimezone({
      clientTimezone: 'Asia/Jakarta',
      fallbackTimezone: 'Asia/Makassar',
    }),
    'Asia/Jakarta'
  );
});

test('generateAttendanceCsv handles check_out_only rows cleanly', () => {
  const outOnlyLog: AttendanceLog = {
    id: 'log-2',
    employee_id: 'emp-2',
    attendance_date: '2026-12-03',
    check_in_at: '2026-12-03T09:00:00Z',
    check_in_photo_path: null,
    status: 'manual_admin',
    check_in_latitude: null,
    check_in_longitude: null,
    check_in_gps_accuracy: null,
    check_in_distance_meters: null,
    check_in_device_hash: null,
    check_in_camera_label: null,
    check_in_user_agent: null,
    check_out_at: '2026-12-03T09:00:00Z',
    check_out_photo_path: 'out.webp',
    check_out_status: 'on_time',
    check_out_latitude: -6.2,
    check_out_longitude: 106.8,
    check_out_gps_accuracy: 12,
    check_out_distance_meters: null,
    check_out_device_hash: 'xyz',
    check_out_camera_label: 'Front Cam',
    check_out_user_agent: null,
    anomaly_note: `${CHECK_OUT_ONLY_MARKER} Absen pulang tanpa catatan absen masuk`,
    admin_note: null,
    created_at: '2026-12-03T09:00:00Z',
    updated_at: '2026-12-03T09:00:00Z',
  };

  const csv = generateAttendanceCsv(
    [
      {
        log: outOnlyLog,
        employee: { id: 'emp-2', full_name: 'Sari', position: 'Admin' },
        checkOutLocationName: 'Jakarta Pusat',
      },
    ],
    'Asia/Jakarta'
  );

  assert.ok(csv.includes('"Pulang Saja (Tanpa Masuk)"'));
  assert.ok(csv.includes('"\'-"'));
  assert.ok(!csv.includes('"Status Masuk"'));
  assert.ok(!csv.includes('"Status Pulang"'));
  assert.ok(csv.includes('"16:00 WIB"'));
  assert.ok(csv.includes('"Jakarta Pusat"'));
});
