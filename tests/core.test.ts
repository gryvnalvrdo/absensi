import assert from 'node:assert/strict';
import test from 'node:test';
import { generateAttendanceCsv, sanitizeCsvCell } from '../src/features/admin/utils/csvExporter';
import {
  CHECK_OUT_ONLY_MARKER,
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '../src/lib/attendance/dailyState';
import {
  evaluateAttendanceScheduleWindow,
  formatWaitDurationId,
  getScheduleWindowSnapshot,
  isSaturdayDateStr,
  resolveAutomaticActionType,
} from '../src/lib/attendance/scheduleWindow';
import { validateAndResolveAdminIdentifier } from '../src/lib/security/adminAccount';
import {
  calculateWorkDurationMinutes,
  formatTimeId,
  formatWorkDurationId,
  getLocalDateTimeParts,
} from '../src/lib/date/timeHelper';
import {
  inferIndonesianTimezoneFromCoords,
  normalizeIndonesianTimezone,
  resolveIndonesianTimezone,
} from '../src/lib/date/timezoneHelper';
import {
  formatDecimalToDms,
  isValidCoordinate,
} from '../src/lib/geo/formatCoords';
import {
  buildStoredDeviceToken,
  doesStoredTokenMatchCookie,
  doesStoredTokenMatchDevice,
  parseStoredDeviceToken,
} from '../src/lib/security/deviceBinding';
import { formatDeviceShortLabel } from '../src/lib/security/deviceToken';
import { validateUploadedImage } from '../src/lib/security/imageValidator';
import { isSameOriginRequest } from '../src/lib/security/originCheck';
import {
  filterPushTargets,
  isAllowedPushEndpoint,
} from '../src/lib/security/pushEndpoint';
import {
  checkRateLimit,
  clearRateLimitKey,
  peekRateLimit,
  recordRateLimitHit,
  resetRateLimitStore,
} from '../src/lib/security/rateLimit';
import {
  signEmployeeSessionToken,
  signLocationToken,
  signSessionProof,
  verifyEmployeeSessionToken,
  verifyLocationToken,
  verifySessionProof,
} from '../src/lib/security/signedProofs';
import { isMissingOfficeIdColumnError } from '../src/lib/supabase/employeeOfficeColumn';
import { detectVirtualCamera } from '../src/lib/security/virtualCamera';
import {
  buildTelegramSummaryKeyboard,
  DEFAULT_TELEGRAM_CONFIG,
  evaluateDynamicScheduleDue,
  isScheduleDayActive,
  parseTimeToMinutes,
} from '../src/lib/telegram/scheduleConfig';
import {
  escapeTelegramHtml,
  isValidSecretToken,
  shiftIsoDateString,
  splitTelegramHtmlChunks,
  toTitleCaseName,
  toTitleCasePosition,
} from '../src/lib/telegram/security';
import type { AttendanceLog } from '../src/types/attendance';

test('isValidCoordinate accepts valid coords and rejects out-of-range or (0,0)', () => {
  assert.equal(isValidCoordinate(-5.14, 119.43), true);
  assert.equal(isValidCoordinate(95, 119.43), false);
  assert.equal(isValidCoordinate(0, 0), false);
});

test('timeHelper calculates local parts, work duration, and formatted times', () => {
  const morningOnTime = new Date('2026-12-02T23:30:00Z');
  assert.equal(
    getLocalDateTimeParts(morningOnTime, 'Asia/Makassar').dateStr,
    '2026-12-03'
  );
  assert.equal(formatTimeId(morningOnTime, 'Asia/Makassar'), '07:30 WITA');
  assert.equal(formatTimeId(morningOnTime, 'Asia/Jakarta'), '06:30 WIB');
  assert.equal(formatTimeId(morningOnTime, 'Asia/Jayapura'), '08:30 WIT');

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

test('generateAttendanceCsv adds BOM, neutralizes formula injection, and infers timezone per row GPS', () => {
  const makassarLog: AttendanceLog = {
    check_in_late_after: null,
    check_in_late_minutes: null,
    id: 'log-1',
    employee_id: 'emp-1',
    attendance_date: '2026-12-03',
    check_in_at: '2026-12-03T00:00:00Z',
    check_in_photo_path: null,
    status: 'present',
    check_in_latitude: -5.14,
    check_in_longitude: 119.43,
    check_in_gps_accuracy: 10,
    check_in_distance_meters: null,
    check_in_device_hash: 'abc',
    check_in_camera_label: 'Front Cam',
    check_in_user_agent: null,
    check_out_at: '2026-12-03T09:00:00Z',
    check_out_photo_path: null,
    check_out_status: 'on_time',
    check_out_latitude: -6.2,
    check_out_longitude: 106.8,
    check_out_gps_accuracy: 12,
    check_out_distance_meters: null,
    check_out_device_hash: 'abc',
    check_out_camera_label: 'Front Cam',
    check_out_user_agent: null,
    anomaly_note: null,
    admin_note: null,
    created_at: '2026-12-03T00:00:00Z',
    updated_at: '2026-12-03T09:00:00Z',
  };

  const csv = generateAttendanceCsv(
    [
      {
        log: makassarLog,
        employee: { id: 'emp-1', full_name: '=CMD()', position: 'Staf' },
        checkInLocationName: 'Jl. Pettarani, Makassar',
        checkOutLocationName: 'Jakarta Pusat',
      },
    ],
    'Asia/Makassar'
  );

  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=CMD()"'));
  assert.ok(csv.includes('"08:00 WITA"'));
  assert.ok(csv.includes('"16:00 WIB"'));
  assert.ok(csv.includes('"Jl. Pettarani, Makassar"'));
  assert.ok(csv.includes('5°08\'24.0""S, 119°25\'48.0""E'));
  assert.ok(csv.includes('"9 jam"'));
  assert.ok(!csv.includes('"Catatan Anomali"'));
  assert.ok(!csv.includes('"Catatan Admin"'));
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

test('isSameOriginRequest enforces same-origin on mutating requests', () => {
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

  const headerlessPostReq = new Request('https://absensi.vercel.app/api/attendance/session', {
    method: 'POST',
    headers: {
      host: 'absensi.vercel.app',
    },
  });
  assert.equal(isSameOriginRequest(headerlessPostReq), false);

  const crossSiteFetchReq = new Request('https://absensi.vercel.app/api/attendance/session', {
    method: 'POST',
    headers: {
      host: 'absensi.vercel.app',
      origin: 'https://absensi.vercel.app',
      'sec-fetch-site': 'cross-site',
    },
  });
  assert.equal(isSameOriginRequest(crossSiteFetchReq), false);
});

test('dailyState classifies all 4 daily outcomes accurately', () => {
  assert.equal(getDailyCompletionStatus(null), 'absent');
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

  const upgradedAfterCheckIn = {
    status: 'present' as const,
    check_in_photo_path: 'in.webp',
    check_in_latitude: -2.53,
    check_out_at: '2026-12-03T09:00:00Z',
    anomaly_note: `${CHECK_OUT_ONLY_MARKER} residual`,
  };
  assert.equal(isCheckOutOnlyLog(upgradedAfterCheckIn), false);
  assert.equal(getDailyCompletionStatus(upgradedAfterCheckIn), 'complete');
});

test('timezoneHelper infers and resolves WIB, WITA, and WIT accurately', () => {
  assert.equal(normalizeIndonesianTimezone('Asia/Pontianak'), 'Asia/Jakarta');
  assert.equal(normalizeIndonesianTimezone('Asia/Ujung_Pandang'), 'Asia/Makassar');
  assert.equal(normalizeIndonesianTimezone('Asia/Jayapura'), 'Asia/Jayapura');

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
    check_in_late_after: null,
    check_in_late_minutes: null,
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
    'Asia/Makassar'
  );

  assert.ok(csv.includes('"Pulang Saja (Tanpa Masuk)"'));
  assert.ok(csv.includes('"\'-"'));
  assert.ok(!csv.includes('"Status Masuk"'));
  assert.ok(!csv.includes('"Status Pulang"'));
  assert.ok(csv.includes('"16:00 WIB"'));
  assert.ok(csv.includes('"Jakarta Pusat"'));
});

test('deviceBinding enforces cookie-only ownership and device token parsing', () => {
  const cookieA = 'cookie-uuid-1111-aaaa-bbbb';
  const cookieB = 'cookie-uuid-2222-cccc-dddd';
  const stored = buildStoredDeviceToken('clienthash123456', cookieA);

  assert.equal(formatDeviceShortLabel(stored), 'clienthash12');
  const parsed = parseStoredDeviceToken(stored);
  assert.equal(parsed.clientToken, 'clienthash123456');
  assert.ok(parsed.cookieToken && parsed.cookieToken.length === 24);

  // SEC-02: cookie-only ownership ignores client-supplied device hash
  assert.equal(doesStoredTokenMatchCookie(stored, cookieA), true);
  assert.equal(doesStoredTokenMatchCookie(stored, cookieB), false);
  assert.equal(doesStoredTokenMatchCookie(stored, null), false);

  // Conflict matching (catches user clearing localStorage OR clearing cookies)
  assert.equal(
    doesStoredTokenMatchDevice(stored, 'newclienthash888', cookieA),
    true
  );
  assert.equal(
    doesStoredTokenMatchDevice(stored, 'clienthash123456', cookieB),
    true
  );
  assert.equal(
    doesStoredTokenMatchDevice(stored, 'brandnewhash7777', cookieB),
    false
  );
});

test('evaluateAttendanceScheduleWindow enforces 08:30-09:00 check-in and >= 17:00 check-out across Indonesian timezones', () => {
  const lockedPolicy = { lockCheckInWindow: true };
  // WITA = UTC+8:
  // 08:29:59 WITA = 00:29:59Z -> closed when lockCheckInWindow is true
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-04T00:29:59Z'),
      'check_in',
      'Asia/Makassar',
      { policy: lockedPolicy }
    ).allowed,
    false
  );
  // 08:30:00 WITA = 00:30:00Z -> open
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-04T00:30:00Z'),
      'check_in',
      'Asia/Makassar',
      { policy: lockedPolicy }
    ).allowed,
    true
  );
  // 09:00:59 WITA = 01:00:59Z -> still open
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-04T01:00:59Z'),
      'check_in',
      'Asia/Makassar',
      { policy: lockedPolicy }
    ).allowed,
    true
  );
  // 09:01:00 WITA = 01:01:00Z -> closed without submit grace, open with submit grace
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-04T01:01:00Z'),
      'check_in',
      'Asia/Makassar',
      { policy: lockedPolicy }
    ).allowed,
    false
  );
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-04T01:01:30Z'),
      'check_in',
      'Asia/Makassar',
      { allowCheckInSubmitGrace: true, policy: lockedPolicy }
    ).allowed,
    true
  );
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-04T01:02:30Z'),
      'check_in',
      'Asia/Makassar',
      { allowCheckInSubmitGrace: true, policy: lockedPolicy }
    ).allowed,
    false
  );

  // Check-out at 16:59:59 WITA = 08:59:59Z -> closed; 17:00:00 WITA = 09:00:00Z -> open
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-04T08:59:59Z'),
      'check_out',
      'Asia/Makassar'
    ).allowed,
    false
  );
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-04T09:00:00Z'),
      'check_out',
      'Asia/Makassar'
    ).allowed,
    true
  );

  // At 01:00:00Z: WITA is 09:00 (check-in open), WIB is 08:00 (too early), WIT is 10:00 (closed)
  const snapWita = getScheduleWindowSnapshot(
    new Date('2026-12-04T01:00:00Z'),
    'Asia/Makassar',
    lockedPolicy
  );
  const snapWib = getScheduleWindowSnapshot(
    new Date('2026-12-04T01:00:00Z'),
    'Asia/Jakarta',
    lockedPolicy
  );
  const snapWit = getScheduleWindowSnapshot(
    new Date('2026-12-04T01:00:00Z'),
    'Asia/Jayapura',
    lockedPolicy
  );
  assert.equal(snapWita.checkInOpen, true);
  assert.equal(snapWib.checkInOpen, false);
  assert.equal(snapWit.checkInOpen, false);
  assert.equal(snapWita.checkOutOpen, false);
  assert.equal(snapWita.checkOutWaitText, '8 jam lagi');

  // Dynamic countdown wait strings
  assert.equal(formatWaitDurationId(15 * 60), '15 menit lagi');
  assert.equal(formatWaitDurationId(8 * 3600), '8 jam lagi');
  assert.equal(formatWaitDurationId(7 * 3600 + 30 * 60), '7 jam 30 menit lagi');

  const morningSnap = getScheduleWindowSnapshot(
    new Date('2026-12-04T00:15:00Z'), // 08:15 WITA
    'Asia/Makassar',
    lockedPolicy
  );
  assert.equal(morningSnap.checkInOpen, false);
  assert.equal(morningSnap.checkInWaitText, '15 menit lagi');
  assert.ok(morningSnap.checkInReason?.includes('15 menit lagi'));

  const midDaySnap = getScheduleWindowSnapshot(
    new Date('2026-12-04T01:30:00Z'), // 09:30 WITA
    'Asia/Makassar'
  );
  assert.equal(midDaySnap.checkOutOpen, false);
  assert.equal(midDaySnap.checkOutWaitText, '7 jam 30 menit lagi');
  assert.ok(midDaySnap.checkOutReason?.includes('7 jam 30 menit lagi'));
});

test('Telegram helpers sanitize HTML and verify secret tokens safely', () => {
  assert.equal(
    escapeTelegramHtml('<script>alert("x")</script> & A > B'),
    '&lt;script&gt;alert("x")&lt;/script&gt; &amp; A &gt; B'
  );

  assert.equal(
    isValidSecretToken('super-secret-token-123', 'super-secret-token-123'),
    true
  );
  assert.equal(
    isValidSecretToken('wrong-secret-token-123', 'super-secret-token-123'),
    false
  );
  assert.equal(isValidSecretToken('short', 'short'), false);
  assert.equal(isValidSecretToken(null, 'super-secret-token-123'), false);
  assert.equal(isValidSecretToken('super-secret-token-123', undefined), false);

  // Title-case name & position formatting
  assert.equal(toTitleCaseName('  LUTFI   H.  BUOLO '), 'Lutfi H. Buolo');
  assert.equal(toTitleCaseName('bobby'), 'Bobby');
  assert.equal(toTitleCaseName('Agustiawan mustapa'), 'Agustiawan Mustapa');

  assert.equal(toTitleCasePosition('spv ops'), 'SPV Ops');
  assert.equal(toTitleCasePosition('Direct sales'), 'Direct Sales');
  assert.equal(toTitleCasePosition('Ds'), 'DS');
  assert.equal(toTitleCasePosition('MGR CNM'), 'MGR CNM');
  assert.equal(
    toTitleCasePosition('Admin sales retail gorut'),
    'Admin Sales Retail Gorut'
  );

  // Date shifting & HTML chunk splitting
  assert.equal(shiftIsoDateString('2026-12-04', -1), '2026-12-03');
  assert.equal(shiftIsoDateString('2026-03-01', -1), '2026-02-28');
  const chunks = splitTelegramHtmlChunks(
    Array.from({ length: 15 }, (_, i) => `Baris ${i + 1}: teks panjang`).join(
      '\n'
    ),
    80
  );
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 80));
});

test('Telegram dynamic schedule evaluator triggers within window and respects active days and dedup dates', () => {
  assert.equal(parseTimeToMinutes('10:00'), 600);
  assert.equal(parseTimeToMinutes('18:30'), 1110);
  assert.equal(parseTimeToMinutes('25:00'), null);
  assert.equal(parseTimeToMinutes('abc'), null);

  // 2026-12-04 is Friday; 2026-12-05 is Saturday; 2026-12-06 is Sunday (in WITA)
  const fridayNoon = new Date('2026-12-04T04:00:00Z');
  const saturdayNoon = new Date('2026-12-05T04:00:00Z');
  const sundayNoon = new Date('2026-12-06T04:00:00Z');

  assert.equal(isScheduleDayActive(fridayNoon, 'Asia/Makassar', 'mon_fri'), true);
  assert.equal(isScheduleDayActive(saturdayNoon, 'Asia/Makassar', 'mon_fri'), false);
  assert.equal(isScheduleDayActive(saturdayNoon, 'Asia/Makassar', 'mon_sat'), true);
  assert.equal(isScheduleDayActive(sundayNoon, 'Asia/Makassar', 'mon_sat'), false);
  assert.equal(isScheduleDayActive(sundayNoon, 'Asia/Makassar', 'all'), true);

  // 10:05 WITA = 02:05Z -> morning due!
  const at1005 = new Date('2026-12-04T02:05:00Z');
  const due1 = evaluateDynamicScheduleDue(DEFAULT_TELEGRAM_CONFIG, at1005);
  assert.equal(due1.todayStr, '2026-12-04');
  assert.equal(due1.sendMorning, true);
  assert.equal(due1.sendEvening, false);

  // Already sent morning today -> skipped
  const due2 = evaluateDynamicScheduleDue(
    { ...DEFAULT_TELEGRAM_CONFIG, lastMorningSentDate: '2026-12-04' },
    at1005
  );
  assert.equal(due2.sendMorning, false);

  // 18:10 WITA = 10:10Z -> evening due!
  const at1810 = new Date('2026-12-04T10:10:00Z');
  const due3 = evaluateDynamicScheduleDue(DEFAULT_TELEGRAM_CONFIG, at1810);
  assert.equal(due3.sendMorning, false);
  assert.equal(due3.sendEvening, true);
});

import { splitTelegramHtmlChunks as splitChunksForPolicyTest } from '../src/lib/telegram/security';

test('dynamic schedule policy', () => {
  const policy = { enforceSchedule: true, checkInStartTime: '07:30', checkInEndTime: '08:30', checkOutStartTime: '14:00' };
  const at = (hhmm: string) => new Date(`2026-12-04T${hhmm}:00+08:00`);
  assert.equal(
    evaluateAttendanceScheduleWindow(at('07:45'), 'check_in', 'Asia/Makassar', {
      policy: { ...policy, lockCheckInWindow: true },
    }).allowed,
    true
  );
  assert.equal(
    evaluateAttendanceScheduleWindow(at('07:00'), 'check_in', 'Asia/Makassar', {
      policy: { ...policy, lockCheckInWindow: true },
    }).allowed,
    false
  );
  assert.equal(
    evaluateAttendanceScheduleWindow(at('07:00'), 'check_in', 'Asia/Makassar', {
      policy: { ...policy, lockCheckInWindow: false },
    }).allowed,
    true
  );
  assert.equal(evaluateAttendanceScheduleWindow(at('13:00'), 'check_out', 'Asia/Makassar', { policy }).allowed, false);
  assert.equal(evaluateAttendanceScheduleWindow(at('14:30'), 'check_out', 'Asia/Makassar', { policy }).allowed, true);
  const flex = evaluateAttendanceScheduleWindow(at('03:00'), 'check_in', 'Asia/Makassar', { policy: { enforceSchedule: false } });
  assert.equal(flex.allowed, true);
  assert.equal(flex.windowLabel, 'Fleksibel');
});

test('expandable blockquote stays balanced across chunks', () => {
  const lines = Array.from({ length: 300 }, (_, i) => `${i + 1}. Nama Karyawan Panjang Sekali`).join('\n');
  const chunks = splitChunksForPolicyTest(`Header\n<blockquote expandable>${lines}</blockquote>`);
  assert.ok(chunks.length > 1);
  for (const c of chunks) {
    const open = (c.match(/<blockquote/g) ?? []).length;
    const close = (c.match(/<\/blockquote>/g) ?? []).length;
    assert.equal(open, close);
  }
});

import { getClientIp } from '../src/lib/apiResponse';
import {
  isAllowedPersonName,
  normalizePersonText,
  validateAdminEmployeePositionInput,
} from '../src/lib/attendance/personName';
import { mapWithConcurrency } from '../src/lib/concurrency';
import { fetchAllRows } from '../src/lib/supabase/pagination';

test('sanitizeCsvCell neutralizes formula triggers after interior separators and newlines', () => {
  assert.equal(sanitizeCsvCell('Budi;=1+1;x'), `"Budi;'=1+1;x"`);
  assert.equal(sanitizeCsvCell('Staf; +SUM(A1)'), `"Staf; '+SUM(A1)"`);
  // Baris baru dibuang agar parser naif tidak memecah sel menjadi baris baru
  // yang diawali '='.
  assert.equal(sanitizeCsvCell('baris1\n=HYPERLINK("x")'), '"baris1 =HYPERLINK(""x"")"');
  assert.equal(sanitizeCsvCell('=1+1'), `"'=1+1"`);
  assert.equal(sanitizeCsvCell('Jl. Sudirman, Makassar'), '"Jl. Sudirman, Makassar"');
});

test('checkRateLimit keeps a long-window counter when a short-window key triggers pruning', () => {
  resetRateLimitStore();
  const t0 = 1_000_000;
  const loginWindow = 15 * 60_000;
  for (let i = 0; i < 5; i += 1) {
    assert.equal(checkRateLimit('admin_login:1.2.3.4', 5, loginWindow, t0).allowed, true);
  }
  assert.equal(checkRateLimit('admin_login:1.2.3.4', 5, loginWindow, t0).allowed, false);

  // Request publik berjendela 60 detik memicu pemangkasan global.
  checkRateLimit('status:5.6.7.8', 60, 60_000, t0 + 61_000);

  assert.equal(
    checkRateLimit('admin_login:1.2.3.4', 5, loginWindow, t0 + 62_000).allowed,
    false
  );
  resetRateLimitStore();
});

test('peekRateLimit, recordRateLimitHit, and clearRateLimitKey track failures without penalizing clean logins', () => {
  resetRateLimitStore();
  const t0 = 2_000_000;
  const windowMs = 15 * 60_000;
  const key = 'admin_login_pair:198.51.100.10:admin@example.com';

  assert.equal(peekRateLimit(key, 5, windowMs, t0).remaining, 5);
  for (let i = 0; i < 4; i += 1) {
    assert.equal(recordRateLimitHit(key, 5, windowMs, t0 + i).allowed, true);
  }
  assert.equal(peekRateLimit(key, 5, windowMs, t0 + 10).remaining, 1);

  assert.equal(recordRateLimitHit(key, 5, windowMs, t0 + 20).allowed, true);
  assert.equal(peekRateLimit(key, 5, windowMs, t0 + 30).allowed, false);

  clearRateLimitKey(key);
  assert.equal(peekRateLimit(key, 5, windowMs, t0 + 40).allowed, true);
  assert.equal(peekRateLimit(key, 5, windowMs, t0 + 40).remaining, 5);
  resetRateLimitStore();
});

test('getClientIp prefers the platform x-real-ip and never the client-written first X-Forwarded-For item', () => {
  const withRealIp = new Request('https://absen.test/api', {
    headers: { 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '1.1.1.1, 203.0.113.7' },
  });
  assert.equal(getClientIp(withRealIp), '203.0.113.7');

  const forwardedOnly = new Request('https://absen.test/api', {
    headers: { 'x-forwarded-for': '6.6.6.6, 198.51.100.9' },
  });
  assert.equal(getClientIp(forwardedOnly), '198.51.100.9');

  assert.equal(getClientIp(new Request('https://absen.test/api')), 'unknown');
});

test('person names are canonicalized and restricted to Latin script', () => {
  assert.equal(normalizePersonText('  Bu\u200Bdi   Santoso\u00A0 '), 'Budi Santoso');
  assert.equal(normalizePersonText('Ｂｕｄｉ'), 'Budi');
  assert.equal(isAllowedPersonName('Budi Santoso'), true);
  assert.equal(isAllowedPersonName('Ni Luh Putu (Ayu)'), true);
  assert.equal(isAllowedPersonName("Nguyễn Văn O’Brien-2"), true);
  // 'а' Kiril yang tampak sama dengan 'a' Latin
  assert.equal(isAllowedPersonName('Budi S\u0430ntoso'), false);
  assert.equal(isAllowedPersonName('Budi;=1+1'), false);
  assert.equal(isAllowedPersonName('B*'), false);
  assert.equal(isAllowedPersonName('12345'), false);
  assert.equal(isAllowedPersonName('---'), false);

  assert.deepEqual(validateAdminEmployeePositionInput(''), { valid: true, value: '' });
  assert.deepEqual(validateAdminEmployeePositionInput('-'), { valid: true, value: '-' });
  assert.deepEqual(validateAdminEmployeePositionInput('Karyawan'), {
    valid: true,
    value: 'Karyawan',
  });
  assert.deepEqual(validateAdminEmployeePositionInput('  Admin   Gudang '), {
    valid: true,
    value: 'Admin Gudang',
  });
  assert.equal(validateAdminEmployeePositionInput('=CMD|calc').valid, false);
  assert.equal(validateAdminEmployeePositionInput('12345').valid, false);
});

test('fetchAllRows reads every page even when the server caps rows below the page size', async () => {
  const source = Array.from({ length: 2_345 }, (_, i) => ({ id: i }));
  for (const serverMaxRows of [1_000, 400]) {
    const calls: Array<[number, number]> = [];
    const { data, error } = await fetchAllRows<{ id: number }>(async (from, to) => {
      calls.push([from, to]);
      const end = Math.min(to + 1, from + serverMaxRows);
      return { data: source.slice(from, end), error: null };
    });
    assert.equal(error, null);
    assert.equal(data.length, source.length);
    assert.deepEqual(
      data.map((row) => row.id),
      source.map((row) => row.id)
    );
    assert.ok(calls.length > 1);
  }
});

test('mapWithConcurrency preserves order and never exceeds the limit', async () => {
  let active = 0;
  let peak = 0;
  const results = await mapWithConcurrency([5, 1, 4, 2, 3, 0], 2, async (value) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, value));
    active -= 1;
    return value * 10;
  });
  assert.deepEqual(results, [50, 10, 40, 20, 30, 0]);
  assert.ok(peak <= 2);
});

import {
  formatEmployeePositionLabel,
  hasMultipleNameWords,
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
  validateCompleteFullNameInput,
  validateEmployeePositionInput,
} from '../src/lib/attendance/personName';
import {
  computeMonthlyRecap,
  generateMonthlyRecapCsv,
} from '../src/lib/attendance/monthlyRecap';
import {
  DEFAULT_ATTENDANCE_POLICY,
  DEFAULT_OFFICE_LOCATIONS,
} from '../src/lib/attendance/policyConfig';
import {
  buildIsoTimestampInTimezone,
  evaluateCheckInLateness,
} from '../src/lib/attendance/scheduleWindow';
import {
  evaluateGeofence,
  isAllowedGoogleMapsUrl,
  parseGoogleMapsCoords,
  resolveOfficeForLog,
} from '../src/lib/geo/geofence';

test('evaluateGeofence verifies 2 office locations, accuracy limit, and exempt employees', () => {
  const geoPolicy = {
    enforceGeofence: true,
    maxGpsAccuracyMeters: 100,
    officeLocations: DEFAULT_OFFICE_LOCATIONS,
  };

  // Di dalam Kantor Amurang (5m)
  const inAmurang = evaluateGeofence({
    latitude: 1.18442,
    longitude: 124.57381,
    gpsAccuracy: 8,
    policy: geoPolicy,
  });
  assert.equal(inAmurang.allowed, true);
  assert.equal(inAmurang.matchedOffice?.name, 'Kantor Amurang');

  // Di dalam Kantor Kotamobagu (~22m)
  const inKtg = evaluateGeofence({
    latitude: 0.7403,
    longitude: 124.31415,
    gpsAccuracy: 16,
    policy: geoPolicy,
  });
  assert.equal(inKtg.allowed, true);
  assert.equal(inKtg.matchedOffice?.name, 'Kantor Kotamobagu');

  // Di luar radius (>120m dari Amurang)
  const outside = evaluateGeofence({
    latitude: 1.1856,
    longitude: 124.57381,
    gpsAccuracy: 10,
    policy: geoPolicy,
  });
  assert.equal(outside.allowed, false);
  assert.ok((outside.distanceMeters ?? 0) > 100);

  // GPS lemah (>100m accuracy) ditolak meski koordinat di titik kantor
  const poorGps = evaluateGeofence({
    latitude: 1.1843826,
    longitude: 124.5738108,
    gpsAccuracy: 500,
    policy: geoPolicy,
  });
  assert.equal(poorGps.allowed, false);

  // Karyawan Bebas Lokasi tetap lolos walau ~160km jauhnya
  const exemptRes = evaluateGeofence({
    latitude: 0.8108,
    longitude: 122.8772,
    gpsAccuracy: 2000,
    policy: geoPolicy,
    isExempt: true,
  });
  assert.equal(exemptRes.allowed, true);
  assert.equal(exemptRes.exempt, true);
  assert.equal(exemptRes.matchedOffice, null);

  // Karyawan Bebas Lokasi tetap mencatat kantor bila berada di dalam radius
  const exemptInOffice = evaluateGeofence({
    latitude: 1.18442,
    longitude: 124.57381,
    gpsAccuracy: 8,
    policy: geoPolicy,
    isExempt: true,
  });
  assert.equal(exemptInOffice.allowed, true);
  assert.equal(exemptInOffice.exempt, true);
  assert.equal(exemptInOffice.matchedOffice?.name, 'Kantor Amurang');

  assert.equal(DEFAULT_ATTENDANCE_POLICY.companyName, 'Absensi GMM');
});

test('parseGoogleMapsCoords extracts lat/lng from URLs and raw text', () => {
  assert.deepEqual(
    parseGoogleMapsCoords('https://www.google.com/maps?q=1.1843826,124.5738108&z=17&hl=en'),
    { latitude: 1.1843826, longitude: 124.5738108 }
  );
  assert.deepEqual(
    parseGoogleMapsCoords('https://maps.google.com/@0.7404942,124.3141152,17z'),
    { latitude: 0.7404942, longitude: 124.3141152 }
  );
  assert.deepEqual(parseGoogleMapsCoords('1.1843826, 124.5738108'), {
    latitude: 1.1843826,
    longitude: 124.5738108,
  });
  assert.equal(parseGoogleMapsCoords('not a coordinate'), null);
});

test('evaluateCheckInLateness and buildIsoTimestampInTimezone compute WITA timestamps accurately', () => {
  assert.deepEqual(
    evaluateCheckInLateness('2026-12-08T08:59:00+08:00', 'Asia/Makassar', '09:00'),
    { isLate: false, lateMinutes: 0 }
  );
  assert.deepEqual(
    evaluateCheckInLateness('2026-12-08T09:00:59+08:00', 'Asia/Makassar', '09:00'),
    { isLate: false, lateMinutes: 0 }
  );
  assert.deepEqual(
    evaluateCheckInLateness('2026-12-08T09:01:00+08:00', 'Asia/Makassar', '09:00'),
    { isLate: true, lateMinutes: 1 }
  );
  assert.deepEqual(
    evaluateCheckInLateness('2026-12-08T09:15:30+08:00', 'Asia/Makassar', '09:00'),
    { isLate: true, lateMinutes: 15 }
  );
  assert.equal(
    buildIsoTimestampInTimezone('2026-12-08', '09:00', 'Asia/Makassar'),
    '2026-12-08T01:00:00.000Z'
  );
});

test('dailyState treats manual_admin check-in without CHECK_OUT_ONLY_MARKER as checked in', () => {
  const manualInPendingOut = {
    status: 'manual_admin' as const,
    check_in_photo_path: null,
    check_in_latitude: null,
    check_out_at: null,
    anomaly_note: null,
  };
  assert.equal(isCheckOutOnlyLog(manualInPendingOut), false);
  assert.equal(getDailyCompletionStatus(manualInPendingOut), 'check_in_only');

  const manualInComplete = {
    status: 'manual_admin' as const,
    check_in_photo_path: null,
    check_in_latitude: null,
    check_out_at: '2026-12-08T09:05:00Z',
    anomaly_note: null,
  };
  assert.equal(isCheckOutOnlyLog(manualInComplete), false);
  assert.equal(getDailyCompletionStatus(manualInComplete), 'complete');
});

test('self-completion helpers detect unset positions, single-word names, and validate inputs', () => {
  assert.equal(isEmployeePositionUnset(''), true);
  assert.equal(isEmployeePositionUnset('-'), true);
  assert.equal(isEmployeePositionUnset('Karyawan'), true);
  assert.equal(isEmployeePositionUnset('  karyawan  '), true);
  assert.equal(isEmployeePositionUnset('A'), true);
  assert.equal(isEmployeePositionUnset('Admin Sales'), false);

  assert.equal(hasMultipleNameWords('Antonius'), false);
  assert.equal(hasMultipleNameWords('  Antonius  '), false);
  assert.equal(hasMultipleNameWords('Antonius Manoppo'), true);

  assert.equal(needsEmployeeFullNameInput('Antonius', ''), true);
  assert.equal(needsEmployeeFullNameInput('Antonius', 'Karyawan'), true);
  assert.equal(needsEmployeeFullNameInput('Hendra S Lontoh', ''), false);
  assert.equal(needsEmployeeFullNameInput('Antonius', 'Spv Ops'), false);

  assert.equal(validateEmployeePositionInput('').valid, false);
  assert.equal(validateEmployeePositionInput('A').valid, false);
  assert.equal(validateEmployeePositionInput('-').valid, false);
  assert.equal(validateEmployeePositionInput('Karyawan').valid, false);
  assert.equal(validateEmployeePositionInput('karyawan').valid, false);
  assert.equal(validateEmployeePositionInput('12345').valid, false);
  assert.deepEqual(validateEmployeePositionInput('  Admin   Sales '), {
    valid: true,
    value: 'Admin Sales',
  });
  assert.deepEqual(validateEmployeePositionInput('HR & GA'), {
    valid: true,
    value: 'HR & GA',
  });
  assert.deepEqual(validateEmployeePositionInput('Staff IT / Ops'), {
    valid: true,
    value: 'Staff IT / Ops',
  });

  assert.equal(validateCompleteFullNameInput('').valid, false);
  assert.equal(validateCompleteFullNameInput('Antonius').valid, false);
  assert.equal(validateCompleteFullNameInput('A B').valid, false);
  assert.equal(validateCompleteFullNameInput('Аntonius Manoppo').valid, false);
  assert.deepEqual(validateCompleteFullNameInput('  Antonius   Manoppo  '), {
    valid: true,
    value: 'Antonius Manoppo',
  });
  assert.deepEqual(validateCompleteFullNameInput('Antonius S. Lontoh'), {
    valid: true,
    value: 'Antonius S. Lontoh',
  });

  assert.equal(formatEmployeePositionLabel(''), 'Jabatan belum diisi');
  assert.equal(formatEmployeePositionLabel('Karyawan', '-'), '-');
  assert.equal(formatEmployeePositionLabel('Kasir'), 'Kasir');
});

test('Telegram summary keyboard shows 2 contextual buttons', () => {

  assert.deepEqual(
    buildTelegramSummaryKeyboard('2026-12-08', 'morning').inline_keyboard,
    [
      [
        { text: 'Lihat Semua', callback_data: 'v:all_m:2026-12-08' },
        { text: 'Refresh', callback_data: 'v:morning:2026-12-08' },
      ],
    ]
  );

  assert.deepEqual(
    buildTelegramSummaryKeyboard('2026-12-08', 'evening').inline_keyboard,
    [
      [
        { text: 'Lihat Semua', callback_data: 'v:all:2026-12-08' },
        { text: 'Refresh', callback_data: 'v:evening:2026-12-08' },
      ],
    ]
  );

  assert.deepEqual(
    buildTelegramSummaryKeyboard('2026-12-08', 'all', 'morning')
      .inline_keyboard,
    [
      [
        { text: 'Ringkas', callback_data: 'v:morning:2026-12-08' },
        { text: 'Refresh', callback_data: 'v:all_m:2026-12-08' },
      ],
    ]
  );

  assert.deepEqual(
    buildTelegramSummaryKeyboard('2026-12-08', 'all').inline_keyboard,
    [
      [
        { text: 'Ringkas', callback_data: 'v:evening:2026-12-08' },
        { text: 'Refresh', callback_data: 'v:all:2026-12-08' },
      ],
    ]
  );
});

test('signedProofs enforce HMAC signature, expiry, cookie, and session binding', () => {
  const secret = 'test-secret-key-for-hmac-proofs';
  const now = 1_700_000_000_000;

  const locToken = signLocationToken(
    {
      lat: 1.1843826,
      lng: 124.5738108,
      acc: 12,
      officeId: 'kantor-amurang',
      officeName: 'Kantor Amurang',
      cookieHash: 'cookie-hash-abc',
      exp: now + 60_000,
    },
    secret
  );

  const validLoc = verifyLocationToken(locToken, 'cookie-hash-abc', secret, now);
  assert.equal(validLoc?.officeName, 'Kantor Amurang');

  // Tampered, expired, or wrong cookie must fail
  assert.equal(verifyLocationToken(`${locToken}x`, 'cookie-hash-abc', secret, now), null);
  assert.equal(verifyLocationToken(locToken, 'other-cookie-hash', secret, now), null);
  assert.equal(verifyLocationToken(locToken, 'cookie-hash-abc', secret, now + 60_001), null);

  const proof = signSessionProof(
    {
      token: 'sess-123',
      employeeId: 'emp-1',
      actionType: 'check_in',
      deviceHash: 'devhash123456',
      cookieHash: 'cookie-hash-abc',
      lat: 1.1843826,
      lng: 124.5738108,
      exp: now + 60_000,
    },
    secret
  );

  const expected = {
    token: 'sess-123',
    employeeId: 'emp-1',
    actionType: 'check_in' as const,
    deviceHash: 'devhash123456',
    cookieHash: 'cookie-hash-abc',
  };
  assert.ok(verifySessionProof(proof, expected, secret, now));
  assert.equal(verifySessionProof(`${proof}a`, expected, secret, now), null);
  assert.equal(
    verifySessionProof(proof, { ...expected, employeeId: 'emp-2' }, secret, now),
    null
  );
  assert.equal(
    verifySessionProof(proof, { ...expected, deviceHash: 'other-device' }, secret, now),
    null
  );
  assert.equal(
    verifySessionProof(proof, { ...expected, cookieHash: 'other-cookie' }, secret, now),
    null
  );
  assert.equal(verifySessionProof(proof, expected, secret, now + 60_001), null);
});

test('evaluateGeofence rejects missing or zero gpsAccuracy when enforceGeofence is true', () => {
  const geoPolicy = {
    enforceGeofence: true,
    maxGpsAccuracyMeters: 100,
    officeLocations: DEFAULT_OFFICE_LOCATIONS,
  };

  assert.equal(
    evaluateGeofence({
      latitude: 1.1843826,
      longitude: 124.5738108,
      gpsAccuracy: undefined,
      policy: geoPolicy,
    }).allowed,
    false
  );
  assert.equal(
    evaluateGeofence({
      latitude: 1.1843826,
      longitude: 124.5738108,
      gpsAccuracy: null,
      policy: geoPolicy,
    }).allowed,
    false
  );
  assert.equal(
    evaluateGeofence({
      latitude: 1.1843826,
      longitude: 124.5738108,
      gpsAccuracy: 0,
      policy: geoPolicy,
    }).allowed,
    false
  );
  assert.equal(
    evaluateGeofence({
      latitude: 1.1843826,
      longitude: 124.5738108,
      gpsAccuracy: 12,
      policy: geoPolicy,
    }).allowed,
    true
  );
});

test('isAllowedPushEndpoint allows only official Web Push HTTPS hosts', () => {
  assert.equal(
    isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc123'),
    true
  );
  assert.equal(
    isAllowedPushEndpoint('https://web.push.apple.com/Q12345'),
    true
  );
  assert.equal(
    isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/xyz'),
    true
  );
  assert.equal(
    isAllowedPushEndpoint('https://wns2-sg2p.notify.windows.com/w/?token=123'),
    true
  );

  // Reject SSRF targets, non-HTTPS, custom ports, IPs, localhost
  assert.equal(isAllowedPushEndpoint('http://fcm.googleapis.com/fcm/send/a'), false);
  assert.equal(isAllowedPushEndpoint('https://evil.example.com/steal'), false);
  assert.equal(isAllowedPushEndpoint('https://169.254.169.254/latest'), false);
  assert.equal(isAllowedPushEndpoint('https://127.0.0.1/admin'), false);
  assert.equal(isAllowedPushEndpoint('https://localhost/test'), false);
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com:8443/send'), false);
});

test('resolveAutomaticActionType chooses Masuk/Pulang automatically by status and clock', () => {
  // Pagi WITA (08:30 WITA = 00:30 UTC): belum absen -> Masuk
  assert.equal(
    resolveAutomaticActionType({
      completionStatus: 'absent',
      now: new Date('2026-12-08T00:30:00Z'),
      timezone: 'Asia/Makassar',
    }),
    'check_in'
  );

  // Sore >= 17:00 WITA (09:00 UTC): belum absen -> otomatis Pulang
  assert.equal(
    resolveAutomaticActionType({
      completionStatus: 'absent',
      now: new Date('2026-12-08T09:00:00Z'),
      timezone: 'Asia/Makassar',
    }),
    'check_out'
  );

  // Sudah absen masuk meski masih pagi -> berikutnya Pulang
  assert.equal(
    resolveAutomaticActionType({
      completionStatus: 'check_in_only',
      now: new Date('2026-12-08T02:00:00Z'),
      timezone: 'Asia/Makassar',
    }),
    'check_out'
  );

  // Lengkap atau Pulang Saja -> null (selesai hari ini)
  assert.equal(
    resolveAutomaticActionType({
      completionStatus: 'check_out_only',
      now: new Date('2026-12-08T09:30:00Z'),
      timezone: 'Asia/Makassar',
    }),
    null
  );
  assert.equal(
    resolveAutomaticActionType({
      completionStatus: 'complete',
      now: new Date('2026-12-08T09:30:00Z'),
      timezone: 'Asia/Makassar',
    }),
    null
  );
});

test('parseGoogleMapsCoords prioritizes !3d!4d pin coordinates over @ viewport center', () => {
  const url =
    'https://www.google.com/maps/place/Kantor+Test/@1.1800000,124.5700000,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d1.1843826!4d124.5738108';
  assert.deepEqual(parseGoogleMapsCoords(url), {
    latitude: 1.1843826,
    longitude: 124.5738108,
  });
});

test('validateAndResolveAdminIdentifier resolves usernames and emails cleanly', () => {
  assert.deepEqual(
    validateAndResolveAdminIdentifier('hr_cabang', 'absensi.id'),
    {
      valid: true,
      email: 'hr_cabang@absensi.id',
      username: 'hr_cabang',
    }
  );
  assert.deepEqual(
    validateAndResolveAdminIdentifier('Ops@Company.CO.ID', 'absensi.id'),
    {
      valid: true,
      email: 'ops@company.co.id',
      username: null,
    }
  );
  assert.equal(validateAndResolveAdminIdentifier('ab', 'absensi.id').valid, false);
  assert.equal(
    validateAndResolveAdminIdentifier('bad user name', 'absensi.id').valid,
    false
  );
  assert.equal(
    validateAndResolveAdminIdentifier('bad@email', 'absensi.id').valid,
    false
  );
});

test('resolveOfficeForLog matches offices from check-in or check-out GPS coordinates', () => {
  const amurangLog = {
    check_in_latitude: 1.1844,
    check_in_longitude: 124.5738,
    check_out_latitude: null,
    check_out_longitude: null,
  };
  assert.deepEqual(resolveOfficeForLog(amurangLog, DEFAULT_OFFICE_LOCATIONS), {
    officeId: 'kantor-amurang',
    officeName: 'Kantor Amurang',
    distanceMeters: 2,
  });

  // Fallback ke koordinat pulang jika check-in null
  const ktgCheckOutLog = {
    check_in_latitude: null,
    check_in_longitude: null,
    check_out_latitude: 0.7405,
    check_out_longitude: 124.3141,
  };
  assert.deepEqual(
    resolveOfficeForLog(ktgCheckOutLog, DEFAULT_OFFICE_LOCATIONS),
    {
      officeId: 'kantor-kotamobagu',
      officeName: 'Kantor Kotamobagu',
      distanceMeters: 2,
    }
  );

  // Terlalu jauh (> 500m) atau tidak ada GPS -> null
  assert.equal(
    resolveOfficeForLog(
      {
        check_in_latitude: -6.2,
        check_in_longitude: 106.8,
        check_out_latitude: null,
        check_out_longitude: null,
      },
      DEFAULT_OFFICE_LOCATIONS
    ),
    null
  );
  assert.equal(resolveOfficeForLog(null, DEFAULT_OFFICE_LOCATIONS), null);
});

test('isAllowedGoogleMapsUrl validates official HTTPS Google Maps URLs safely', () => {
  assert.equal(
    isAllowedGoogleMapsUrl('https://maps.app.goo.gl/abc123XYZ'),
    true
  );
  assert.equal(
    isAllowedGoogleMapsUrl('https://www.google.com/maps?q=1.1843826,124.5738108'),
    true
  );
  assert.equal(
    isAllowedGoogleMapsUrl('http://maps.app.goo.gl/abc123XYZ'),
    false
  );
  assert.equal(isAllowedGoogleMapsUrl('https://127.0.0.1/admin'), false);
  assert.equal(isAllowedGoogleMapsUrl('https://evil.example.com/maps'), false);
  assert.equal(
    isAllowedGoogleMapsUrl('https://www.google.com:8443/maps?q=1,2'),
    false
  );
});

test('buildTelegramSummaryKeyboard adds branch filter buttons when officeOptions has multiple offices', () => {
  const kbAll = buildTelegramSummaryKeyboard('2026-12-08', 'evening', undefined, {
    offices: [
      { index: 0, name: 'Kantor Amurang' },
      { index: 1, name: 'Kantor Kotamobagu' },
    ],
    selectedIndex: null,
  });
  assert.deepEqual(kbAll.inline_keyboard, [
    [
      { text: 'Lihat Semua', callback_data: 'v:all:2026-12-08' },
      { text: 'Refresh', callback_data: 'v:evening:2026-12-08' },
    ],
    [
      { text: '📍 Amurang', callback_data: 'v:evening:2026-12-08:0' },
      { text: '📍 Kotamobagu', callback_data: 'v:evening:2026-12-08:1' },
    ],
  ]);

  const kbScoped = buildTelegramSummaryKeyboard('2026-12-08', 'all', 'morning', {
    offices: [
      { index: 0, name: 'Kantor Amurang' },
      { index: 1, name: 'Kantor Kotamobagu' },
    ],
    selectedIndex: 0,
  });
  assert.deepEqual(kbScoped.inline_keyboard, [
    [
      { text: 'Ringkas', callback_data: 'v:morning:2026-12-08:0' },
      { text: 'Refresh', callback_data: 'v:all_m:2026-12-08:0' },
    ],
    [
      { text: 'Semua Kantor', callback_data: 'v:all_m:2026-12-08:all' },
      { text: '📍 Kotamobagu', callback_data: 'v:all_m:2026-12-08:1' },
    ],
  ]);
});

test('filterPushTargets delivers smartly and excludes unbound subscribers on evening check-out reminders', () => {
  const subs = [
    { endpoint: 'sub-1', employeeId: 'emp-checked-in' },
    { endpoint: 'sub-2', employeeId: 'emp-absent' },
    { endpoint: 'sub-3', employeeId: null },
  ];

  // Pagi: kecualikan yang sudah absen masuk
  const morningTargets = filterPushTargets(subs, {
    excludeEmployeeIds: new Set(['emp-checked-in']),
  });
  assert.deepEqual(
    morningTargets.map((s) => s.endpoint),
    ['sub-2', 'sub-3']
  );

  // Sore: HANYA kirim ke yang sudah masuk tapi belum pulang (jangan ke unbound null!)
  const eveningTargets = filterPushTargets(subs, {
    onlyEmployeeIds: new Set(['emp-checked-in']),
  });
  assert.deepEqual(
    eveningTargets.map((s) => s.endpoint),
    ['sub-1']
  );
});

test('computeMonthlyRecap aggregates counts, lateness, durations, office scoping, and safe CSV', () => {
  const holidays = [{ date: '2026-12-04', name: 'Libur Kantor' }];
  const employees = [
    { id: 'e1', full_name: '=Budi', position: 'Staff', is_active: true, required_start_date: '2026-12-01' },
    { id: 'e2', full_name: 'Sari', position: 'Kasir', is_active: true, required_start_date: '2026-11-02' },
  ];
  // HR requires Tue/Wed/Thu; Friday is a holiday and Saturday is never required.
  const monthLogs = [
    {
      employee_id: 'e1',
      attendance_date: '2026-12-01',
      check_in_at: '2026-12-01T00:45:00Z', // 08:45 WITA (tepat waktu <= 09:00)
      check_in_photo_path: 'a.webp',
      check_in_late_minutes: 0,
      check_in_latitude: 1.1844,
      check_in_longitude: 124.5738,
      status: 'present' as const,
      check_out_at: '2026-12-01T09:15:00Z', // 17:15 WITA (8 jam 30 menit)
      check_out_latitude: 1.1844,
      check_out_longitude: 124.5738,
      anomaly_note: null,
    },
    {
      employee_id: 'e1',
      attendance_date: '2026-12-02',
      check_in_at: '2026-12-02T01:15:00Z', // 09:15 WITA (+15m terlambat)
      check_in_photo_path: 'b.webp',
      check_in_late_minutes: 23, // Recorded under a different cutoff, not 09:00.
      check_in_latitude: 1.1844,
      check_in_longitude: 124.5738,
      status: 'late' as const,
      check_out_at: null,
      check_out_latitude: null,
      check_out_longitude: null,
      anomaly_note: null,
    },
    {
      employee_id: 'e2',
      attendance_date: '2026-12-01',
      check_in_at: '2026-12-01T00:50:00Z',
      check_in_photo_path: 'c.webp',
      check_in_late_minutes: 0,
      check_in_latitude: 0.7405,
      check_in_longitude: 124.3141,
      status: 'present' as const,
      check_out_at: '2026-12-01T09:00:00Z', // 8 jam 10 menit
      check_out_latitude: 0.7405,
      check_out_longitude: 124.3141,
      anomaly_note: null,
    },
  ];

  const fullRecap = computeMonthlyRecap({
    month: '2026-12',
    todayStr: '2026-12-05',
    officeLocations: DEFAULT_OFFICE_LOCATIONS,
    holidays,
    employees,
    monthLogs,
  });

  assert.equal(fullRecap.workingDaysElapsed, 3);
  assert.equal(fullRecap.rows.length, 2);

  const budi = fullRecap.rows.find((r) => r.employeeId === 'e1')!;
  assert.equal(budi.officeName, 'Kantor Amurang');
  assert.equal(budi.presentDays, 2);
  assert.equal(budi.completeDays, 1);
  assert.equal(budi.onTimeDays, 1);
  assert.equal(budi.lateDays, 1);
  assert.equal(budi.totalLateMinutes, 23);
  assert.equal(budi.missingCheckOutDays, 1);
  assert.equal(budi.absentDays, 1);
  assert.equal(budi.totalWorkMinutes, 510);

  // Filter hanya Kantor Kotamobagu
  const ktgRecap = computeMonthlyRecap({
    month: '2026-12',
    todayStr: '2026-12-05',
    officeLocations: DEFAULT_OFFICE_LOCATIONS,
    holidays,
    employees,
    monthLogs,
    officeFilter: 'kantor-kotamobagu',
  });
  assert.equal(ktgRecap.rows.length, 1);
  assert.equal(ktgRecap.rows[0]?.employeeId, 'e2');

  const csv = generateMonthlyRecapCsv(fullRecap.rows, 'Desember 2026');
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=Budi"'));
  assert.ok(csv.includes('"Kantor Amurang"'));
  assert.ok(csv.includes('"8 jam 30 menit"'));
  assert.ok(csv.includes('"Mulai Wajib Absen"'));
});

test('HR start and required dates, not the first log, determine absences and denominator', () => {
  const holidays = [{ date: '2026-12-04', name: 'Libur Khusus' }];
  const employees = [
    { id: 'e_prior', full_name: 'Andi Lama', position: 'Staff', is_active: true, required_start_date: '2026-11-10' },
    { id: 'e_mid', full_name: 'Budi Baru', position: 'Sales', is_active: true, required_start_date: '2026-12-02' },
    { id: 'e_unknown', full_name: 'Citra Belum', position: 'Kasir', is_active: true, required_start_date: null },
    { id: 'e_future', full_name: 'Dodi Baru', position: 'Teknisi', is_active: true, required_start_date: '2026-12-21' },
  ];

  const log = (employee_id: string, attendance_date: string) => ({
    employee_id,
    attendance_date,
    check_in_at: `${attendance_date}T06:00:00Z`, // Afternoon, but recorded as present.
    check_in_photo_path: 'in.webp',
    check_in_latitude: null,
    check_in_longitude: null,
    status: 'present' as const,
    check_in_late_minutes: null,
    check_out_at: null,
    check_out_latitude: null,
    check_out_longitude: null,
    anomaly_note: null,
  });
  const inputs = {
    month: '2026-12',
    todayStr: '2026-12-05',
    officeLocations: DEFAULT_OFFICE_LOCATIONS,
    holidays,
    employees,
    monthLogs: [
      log('e_mid', '2026-12-01'), // Before this employee's HR start.
      log('e_mid', '2026-12-03'),
      log('e_mid', '2026-12-04'), // Holiday.
      log('e_mid', '2026-12-05'), // Saturday.
      { ...log('e_unknown', '2026-12-02'), status: 'late' as const },
      { ...log('e_unknown', '2026-12-03'), status: 'late' as const, check_in_late_minutes: 11 },
    ],
  };
  const recap = computeMonthlyRecap(inputs);

  assert.equal(recap.workingDaysElapsed, 3);

  const prior = recap.rows.find((r) => r.employeeId === 'e_prior')!;
  assert.equal(prior.workingDaysElapsed, 3);
  assert.equal(prior.presentDays, 0);
  assert.equal(prior.absentDays, 3);
  assert.equal(prior.attendanceRatePercent, 0);

  const mid = recap.rows.find((r) => r.employeeId === 'e_mid')!;
  assert.equal(mid.workingDaysElapsed, 2);
  assert.equal(mid.presentDays, 4);
  assert.equal(mid.requiredPresentDays, 1);
  assert.equal(mid.absentDays, 1);
  assert.equal(mid.onTimeDays, 4);
  assert.equal(mid.attendanceRatePercent, 50);

  const unknown = recap.rows.find((r) => r.employeeId === 'e_unknown')!;
  assert.equal(unknown.requiredStartDate, null);
  assert.equal(unknown.workingDaysElapsed, null);
  assert.equal(unknown.absentDays, null);
  assert.equal(unknown.attendanceRatePercent, null);
  assert.equal(unknown.presentDays, 2);
  assert.equal(unknown.lateDays, 2);
  assert.equal(unknown.totalLateMinutes, null);
  assert.equal(recap.rows.find((r) => r.employeeId === 'e_future')!.absentDays, 0);
  assert.equal(recap.summary.unknownStartEmployees, 1);
  assert.equal(recap.summary.trackedEmployees, 2);
  assert.equal(recap.summary.avgAttendanceRatePercent, 25);
  assert.equal(recap.summary.totalAbsentDays, 4);
  assert.equal(recap.summary.totalLateMinutes, null);
  const onlyUnknown = computeMonthlyRecap({
    ...inputs, employees: employees.filter((e) => e.id === 'e_unknown'),
  });
  assert.equal(onlyUnknown.summary.totalAbsentDays, null);
  assert.equal(onlyUnknown.summary.avgAttendanceRatePercent, null);
  const csv = generateMonthlyRecapCsv([unknown], 'Desember');
  assert.ok(csv.includes('"Belum ditetapkan"'));
  assert.ok(csv.includes('"Menit tidak diketahui"'));

  const beforeFirstLog = computeMonthlyRecap({ ...inputs, month: '2026-11', monthLogs: [] });
  assert.equal(beforeFirstLog.workingDaysElapsed, 21);
  assert.equal(beforeFirstLog.rows.find((r) => r.employeeId === 'e_prior')!.absentDays, 15);
  assert.equal(computeMonthlyRecap({ ...inputs, month: '2027-01', monthLogs: [] }).workingDaysElapsed, 0);
});

test('signedProofs reject empty cookieHash tokens when request has cookieHash', () => {
  const secret = 'test-secret-key-for-cookie-check';
  const now = 1_700_000_000_000;

  const emptyCookieLoc = signLocationToken(
    {
      lat: 1.1843826,
      lng: 124.5738108,
      acc: 12,
      officeId: 'kantor-amurang',
      officeName: 'Kantor Amurang',
      cookieHash: '',
      exp: now + 60_000,
    },
    secret
  );
  assert.equal(
    verifyLocationToken(emptyCookieLoc, 'non-empty-cookie-hash', secret, now),
    null
  );

  const emptyCookieProof = signSessionProof(
    {
      token: 'sess-999',
      employeeId: 'emp-1',
      actionType: 'check_in',
      deviceHash: 'devhash123456',
      cookieHash: '',
      lat: 1.1843826,
      lng: 124.5738108,
      exp: now + 60_000,
    },
    secret
  );
  assert.equal(
    verifySessionProof(
      emptyCookieProof,
      {
        token: 'sess-999',
        employeeId: 'emp-1',
        actionType: 'check_in',
        deviceHash: 'devhash123456',
        cookieHash: 'non-empty-cookie-hash',
      },
      secret,
      now
    ),
    null
  );
});

import { computeAttendanceTimeOverride } from '../src/lib/attendance/overrideTime';
import { keepsElapsedHolidays } from '../src/lib/attendance/hrCalendar';

test('calendar edits may change current/future dates but never rewrite elapsed holidays', () => {
  const past = { date: '2026-12-01', name: 'Libur HR' };
  const today = '2026-12-02';
  const upcoming = { date: today, name: 'Libur' };
  assert.ok(keepsElapsedHolidays([past], [upcoming, past], today));
  assert.ok(!keepsElapsedHolidays([], [past], today));
  assert.ok(!keepsElapsedHolidays([past], [], today));
  assert.ok(!keepsElapsedHolidays([past], [{ ...past, name: 'Diubah' }], today));
});

test('computeAttendanceTimeOverride recalculates status and builds audit note safely', () => {
  // 1. Telat 09:18 diubah ke 08:55 -> jadi present (tepat waktu)
  const fixedToOnTime = computeAttendanceTimeOverride({
    existingLog: {
      attendance_date: '2026-12-09',
      check_in_at: '2026-12-09T01:18:00.000Z', // 09:18 WITA
      check_in_photo_path: '2026-12-09/e1/in.jpg',
      check_in_latitude: 1.1843826,
      check_in_longitude: 124.5738108,
      status: 'late',
      check_out_at: '2026-12-09T09:10:00.000Z', // 17:10 WITA
      check_out_latitude: 1.1843826,
      check_out_longitude: 124.5738108,
      anomaly_note: null,
    },
    checkInTime: '08:55',
    lateAfterTime: '09:00:00', // PostgreSQL time snapshot
    defaultTimezone: 'Asia/Makassar',
    adminName: 'Admin HR',
    customNote: 'Kendala jaringan',
  });
  assert.equal(fixedToOnTime.ok, true);
  if (fixedToOnTime.ok) {
    assert.equal(fixedToOnTime.status, 'present');
    assert.equal(fixedToOnTime.isLate, false);
    assert.equal(fixedToOnTime.lateMinutes, 0);
    assert.equal(fixedToOnTime.checkInAt, '2026-12-09T00:55:00.000Z');
    assert.ok(fixedToOnTime.adminNote.includes('09:18 → 08:55'));
    assert.ok(fixedToOnTime.adminNote.includes('Kendala jaringan'));
  }

  // 2. Telat 09:30 diubah ke 09:10 -> tetap late (+10 menit)
  const stillLate = computeAttendanceTimeOverride({
    existingLog: {
      attendance_date: '2026-12-09',
      check_in_at: '2026-12-09T01:30:00.000Z',
      check_in_photo_path: '2026-12-09/e1/in.jpg',
      check_in_latitude: 1.1843826,
      check_in_longitude: 124.5738108,
      status: 'late',
      check_out_at: null,
      check_out_latitude: null,
      check_out_longitude: null,
      anomaly_note: null,
    },
    checkInTime: '09:10',
    lateAfterTime: '09:00',
    defaultTimezone: 'Asia/Makassar',
    adminName: 'Admin HR',
  });
  assert.equal(stillLate.ok, true);
  if (stillLate.ok) {
    assert.equal(stillLate.status, 'late');
    assert.equal(stillLate.isLate, true);
    assert.equal(stillLate.lateMinutes, 10);
  }

  // 3. Absen manual admin (tanpa foto) diubah ke 08:50 -> tetap manual_admin
  const manualStay = computeAttendanceTimeOverride({
    existingLog: {
      attendance_date: '2026-12-09',
      check_in_at: '2026-12-09T01:00:00.000Z',
      check_in_photo_path: null,
      check_in_latitude: null,
      check_in_longitude: null,
      status: 'manual_admin',
      check_out_at: null,
      check_out_latitude: null,
      check_out_longitude: null,
      anomaly_note: null,
    },
    checkInTime: '08:50',
    lateAfterTime: '09:00',
    defaultTimezone: 'Asia/Makassar',
    adminName: 'Admin HR',
  });
  assert.equal(manualStay.ok, true);
  if (manualStay.ok) {
    assert.equal(manualStay.status, 'manual_admin');
    assert.equal(manualStay.isLate, false);
  }

  // 4. Jam masuk baru lebih lambat dari jam pulang -> ditolak
  const reversed = computeAttendanceTimeOverride({
    existingLog: {
      attendance_date: '2026-12-09',
      check_in_at: '2026-12-09T01:18:00.000Z',
      check_in_photo_path: 'p.jpg',
      check_in_latitude: 1.1843826,
      check_in_longitude: 124.5738108,
      status: 'late',
      check_out_at: '2026-12-09T09:00:00.000Z', // 17:00 WITA
      check_out_latitude: 1.1843826,
      check_out_longitude: 124.5738108,
      anomaly_note: null,
    },
    checkInTime: '17:30',
    lateAfterTime: '09:00',
    defaultTimezone: 'Asia/Makassar',
    adminName: 'Admin HR',
  });
  assert.equal(reversed.ok, false);

  // 5. Log pulang saja ditolak
  const outOnly = computeAttendanceTimeOverride({
    existingLog: {
      attendance_date: '2026-12-09',
      check_in_at: '2026-12-09T09:00:00.000Z',
      check_in_photo_path: null,
      check_in_latitude: null,
      check_in_longitude: null,
      status: 'manual_admin',
      check_out_at: '2026-12-09T09:00:00.000Z',
      check_out_latitude: 1.1843826,
      check_out_longitude: 124.5738108,
      anomaly_note: '[Tanpa Absen Masuk] Absen pulang tanpa catatan absen masuk',
    },
    checkInTime: '08:55',
    lateAfterTime: '09:00',
    defaultTimezone: 'Asia/Makassar',
    adminName: 'Admin HR',
  });
  assert.equal(outOnly.ok, false);

  // 6. Update opsional jam masuk + jam pulang sekaligus
  const bothTimes = computeAttendanceTimeOverride({
    existingLog: {
      attendance_date: '2026-12-09',
      check_in_at: '2026-12-09T01:20:00.000Z', // 09:20 WITA
      check_in_photo_path: 'p.jpg',
      check_in_latitude: 1.1843826,
      check_in_longitude: 124.5738108,
      status: 'late',
      check_out_at: '2026-12-09T09:00:00.000Z', // 17:00 WITA
      check_out_latitude: 1.1843826,
      check_out_longitude: 124.5738108,
      anomaly_note: null,
    },
    checkInTime: '08:58',
    checkOutTime: '17:15',
    lateAfterTime: '09:00',
    defaultTimezone: 'Asia/Makassar',
    adminName: 'Admin HR',
  });
  assert.equal(bothTimes.ok, true);
  if (bothTimes.ok) {
    assert.equal(bothTimes.status, 'present');
    assert.equal(bothTimes.checkOutAt, '2026-12-09T09:15:00.000Z');
    assert.ok(bothTimes.adminNote.includes('pulang 17:00 → 17:15'));
  }
});

test('time correction without a historical cutoff preserves recorded status and unknown minutes', () => {
  const result = computeAttendanceTimeOverride({
    existingLog: {
      attendance_date: '2026-12-01', check_in_at: '2026-12-01T04:30:00Z',
      status: 'late', check_in_photo_path: 'p.jpg',
      check_in_latitude: null, check_in_longitude: null,
      check_out_at: null, check_out_latitude: null, check_out_longitude: null, anomaly_note: null,
    },
    checkInTime: '08:00', lateAfterTime: null,
    defaultTimezone: 'Asia/Makassar', adminName: 'HR',
  });
  assert.ok(result.ok);
  assert.equal(result.status, 'late');
  assert.equal(result.isLate, true);
  assert.equal(result.lateMinutes, null);
});

test('computeAttendanceTimeOverride without customNote generates a valid audit adminNote', () => {
  const result = computeAttendanceTimeOverride({
    existingLog: {
      attendance_date: '2026-12-11',
      check_in_at: '2026-12-11T01:05:00.000Z',
      status: 'late',
      check_in_photo_path: 'p.jpg',
      check_in_latitude: null,
      check_in_longitude: null,
      check_out_at: null,
      check_out_latitude: null,
      check_out_longitude: null,
      anomaly_note: null,
    },
    checkInTime: '09:00',
    lateAfterTime: '09:00',
    defaultTimezone: 'Asia/Makassar',
    adminName: 'HR',
    customNote: '',
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.ok(result.adminNote.trim().length >= 3);
    assert.ok(result.adminNote.trim().length <= 300);
    assert.equal(result.status, 'present');
    assert.equal(result.isLate, false);
  }
});

import {
  findEffectiveHolidayOnDate,
  getIndonesianNationalHolidaysForYear,
  hasFullSkbCalendarForYear,
  resolveEffectiveHolidaysForMonth,
} from '../src/lib/attendance/nationalHolidays';
import { keepsElapsedDateExclusions } from '../src/lib/attendance/hrCalendar';
import { evaluateTelegramSlotGate } from '../src/lib/telegram/scheduleConfig';

test('Indonesian SKB 3 Menteri national holiday datasets cover 2026 & 2027 plus fallback years', () => {
  assert.equal(hasFullSkbCalendarForYear(2026), true);
  assert.equal(hasFullSkbCalendarForYear(2027), true);
  assert.equal(hasFullSkbCalendarForYear(2028), false);

  const nat2026 = getIndonesianNationalHolidaysForYear(2026, {
    includeCutiBersama: false,
  });
  const all2026 = getIndonesianNationalHolidaysForYear(2026, {
    includeCutiBersama: true,
  });
  assert.equal(nat2026.length, 17);
  assert.equal(all2026.length, 25);
  assert.ok(nat2026.some((h) => h.date === '2026-08-17'));
  assert.ok(all2026.some((h) => h.date === '2026-12-24' && h.kind === 'cuti_bersama'));

  const nat2027 = getIndonesianNationalHolidaysForYear(2027, {
    includeCutiBersama: false,
  });
  const all2027 = getIndonesianNationalHolidaysForYear(2027, {
    includeCutiBersama: true,
  });
  assert.equal(nat2027.length, 18);
  assert.equal(all2027.length, 26);
  assert.ok(nat2027.some((h) => h.date === '2027-03-10'));

  const fallback2028 = getIndonesianNationalHolidaysForYear(2028, {
    includeCutiBersama: true,
  });
  assert.ok(fallback2028.some((h) => h.date === '2028-01-01'));
  assert.ok(fallback2028.some((h) => h.date === '2028-04-14')); // Good Friday 2028
  assert.ok(fallback2028.some((h) => h.date === '2028-04-16')); // Easter Sunday 2028
  assert.ok(fallback2028.some((h) => h.date === '2028-05-25')); // Ascension 2028
  assert.ok(fallback2028.some((h) => h.date === '2028-08-17'));
  assert.ok(fallback2028.some((h) => h.date === '2028-12-25'));
});

test('effective holiday resolution respects toggles, exclusions, and custom overrides', () => {
  const basePolicy = {
    holidays: [{ date: '2026-12-25', name: 'Libur Natal Kantor' }],
    useNationalHolidays: true,
    includeCutiBersama: false,
    excludedNationalHolidayDates: ['2026-12-25', '2026-08-17'],
  };

  // Custom holiday always wins even if date is in excludedNationalHolidayDates
  assert.deepEqual(findEffectiveHolidayOnDate('2026-12-25', basePolicy), {
    date: '2026-12-25',
    name: 'Libur Natal Kantor',
    source: 'custom',
  });
  // Excluded national date is not a holiday
  assert.equal(findEffectiveHolidayOnDate('2026-08-17', basePolicy), null);
  // Cuti bersama excluded when includeCutiBersama is false
  assert.equal(findEffectiveHolidayOnDate('2026-12-24', basePolicy), null);
  // Cuti bersama included when includeCutiBersama is true
  assert.deepEqual(
    findEffectiveHolidayOnDate('2026-12-24', {
      ...basePolicy,
      includeCutiBersama: true,
    }),
    {
      date: '2026-12-24',
      name: 'Cuti Bersama Hari Raya Natal',
      source: 'cuti_bersama',
    }
  );
  // National toggle off keeps only custom holidays
  const decNoNational = resolveEffectiveHolidaysForMonth('2026-12', {
    ...basePolicy,
    useNationalHolidays: false,
    includeCutiBersama: true,
  });
  assert.deepEqual(decNoNational, [
    { date: '2026-12-25', name: 'Libur Natal Kantor', source: 'custom' },
  ]);
});

test('keepsElapsedDateExclusions protects past dates while allowing current and future edits', () => {
  const today = '2026-12-12';
  const past = '2026-08-17';
  const future = '2026-12-25';
  assert.equal(keepsElapsedDateExclusions([past], [past, future], today), true);
  assert.equal(keepsElapsedDateExclusions([past, future], [past], today), true);
  assert.equal(keepsElapsedDateExclusions([], [past], today), false);
  assert.equal(keepsElapsedDateExclusions([past], [], today), false);
});

test('evaluateTelegramSlotGate enforces schedule, holidays, and zero-attendance skip', () => {
  assert.deepEqual(
    evaluateTelegramSlotGate({
      isDue: false,
      isHoliday: false,
      skipIfNoAttendance: true,
      attendanceCount: 5,
    }),
    { allow: false, reason: 'not_due' }
  );
  assert.deepEqual(
    evaluateTelegramSlotGate({
      isDue: true,
      isHoliday: true,
      skipIfNoAttendance: true,
      attendanceCount: 3,
    }),
    { allow: false, reason: 'holiday' }
  );
  assert.deepEqual(
    evaluateTelegramSlotGate({
      isDue: true,
      isHoliday: false,
      skipIfNoAttendance: true,
      attendanceCount: 0,
    }),
    { allow: false, reason: 'no_attendance' }
  );
  assert.deepEqual(
    evaluateTelegramSlotGate({
      isDue: true,
      isHoliday: false,
      skipIfNoAttendance: false,
      attendanceCount: 0,
    }),
    { allow: true }
  );
  assert.deepEqual(
    evaluateTelegramSlotGate({
      isDue: true,
      isHoliday: false,
      skipIfNoAttendance: true,
      attendanceCount: 1,
    }),
    { allow: true }
  );
});

test('Saturday allows flexible check-out before 17:00 while weekdays remain locked', () => {
  const lockedPolicy = {
    enforceSchedule: true,
    lockCheckInWindow: true,
    lockCheckOutBeforeStart: true,
    checkInStartTime: '08:30',
    checkInEndTime: '09:00',
    checkOutStartTime: '17:00',
  };

  assert.equal(isSaturdayDateStr('2026-12-11'), false);
  assert.equal(isSaturdayDateStr('2026-12-12'), true);
  assert.equal(isSaturdayDateStr('2026-12-13'), false);

  // Friday 2026-12-11 14:30 WITA (06:30Z) -> check-out locked
  const friOut = evaluateAttendanceScheduleWindow(
    new Date('2026-12-11T06:30:00Z'),
    'check_out',
    'Asia/Makassar',
    { policy: lockedPolicy }
  );
  assert.equal(friOut.allowed, false);

  // Saturday 2026-12-12 10:00 WITA (02:00Z) and 14:30 WITA (06:30Z) -> check-out flexible
  const satMorningOut = evaluateAttendanceScheduleWindow(
    new Date('2026-12-12T02:00:00Z'),
    'check_out',
    'Asia/Makassar',
    { policy: lockedPolicy }
  );
  assert.equal(satMorningOut.allowed, true);
  assert.equal(satMorningOut.windowLabel, 'Sabtu fleksibel');

  const satAfternoonSnap = getScheduleWindowSnapshot(
    new Date('2026-12-12T06:30:00Z'),
    'Asia/Makassar',
    lockedPolicy
  );
  assert.equal(satAfternoonSnap.checkOutOpen, true);
  assert.equal(satAfternoonSnap.checkOutLabel, 'Sabtu fleksibel');

  // Check-in rules still apply on Saturday
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-12T00:45:00Z'), // 08:45 WITA
      'check_in',
      'Asia/Makassar',
      { policy: lockedPolicy }
    ).allowed,
    true
  );
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-12T01:30:00Z'), // 09:30 WITA
      'check_in',
      'Asia/Makassar',
      { policy: lockedPolicy }
    ).allowed,
    false
  );

  // Automatic action type on Saturday morning: absent -> check_in, check_in_only -> check_out
  assert.equal(
    resolveAutomaticActionType({
      completionStatus: 'absent',
      now: new Date('2026-12-12T00:45:00Z'),
      timezone: 'Asia/Makassar',
      policy: lockedPolicy,
    }),
    'check_in'
  );
  assert.equal(
    resolveAutomaticActionType({
      completionStatus: 'check_in_only',
      now: new Date('2026-12-12T02:00:00Z'),
      timezone: 'Asia/Makassar',
      policy: lockedPolicy,
    }),
    'check_out'
  );

  // Sunday 2026-12-13 & Monday 2026-12-14 at 14:30 WITA -> locked again
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-13T06:30:00Z'),
      'check_out',
      'Asia/Makassar',
      { policy: lockedPolicy }
    ).allowed,
    false
  );
  assert.equal(
    evaluateAttendanceScheduleWindow(
      new Date('2026-12-14T06:30:00Z'),
      'check_out',
      'Asia/Makassar',
      { policy: lockedPolicy }
    ).allowed,
    false
  );
});

test('employee session token verifies cookie binding, expiration, and tampering', () => {
  const secret = 'test-secret-key-for-employee-session';
  const now = Date.UTC(2026, 11, 30, 1, 0, 0);
  const token = signEmployeeSessionToken(
    {
      employeeId: '10000000-0000-4000-8000-000000000001',
      cookieHash: 'cookie-hash-abc123',
      exp: now + 60_000,
    },
    secret
  );

  const valid = verifyEmployeeSessionToken(token, 'cookie-hash-abc123', secret, now);
  assert.equal(valid?.employeeId, '10000000-0000-4000-8000-000000000001');

  assert.equal(verifyEmployeeSessionToken(token, 'wrong-cookie-hash', secret, now), null);
  assert.equal(
    verifyEmployeeSessionToken(token, 'cookie-hash-abc123', secret, now + 60_000),
    null
  );
  assert.equal(
    verifyEmployeeSessionToken(`${token}tamper`, 'cookie-hash-abc123', secret, now),
    null
  );
});

test('computeMonthlyRecap prioritizes assigned employee office_id over historical GPS coordinates', () => {
  const recap = computeMonthlyRecap({
    month: '2026-12',
    todayStr: '2026-12-30',
    officeLocations: [
      {
        id: 'office-a',
        name: 'Kantor A',
        latitude: -1.23,
        longitude: 124.56,
        radiusMeters: 100,
        enabled: true,
      },
      {
        id: 'office-b',
        name: 'Kantor B',
        latitude: 0.74,
        longitude: 124.31,
        radiusMeters: 100,
        enabled: true,
      },
    ],
    holidays: [],
    employees: [
      {
        id: 'emp-1',
        full_name: 'Siti Assigned B',
        position: 'Admin',
        office_id: 'office-b',
        is_active: true,
        required_start_date: '2026-12-01',
      },
    ],
    monthLogs: [],
    historyLogs: [
      {
        employee_id: 'emp-1',
        check_in_latitude: -1.23,
        check_in_longitude: 124.56,
        check_out_latitude: null,
        check_out_longitude: null,
      },
    ],
  });

  assert.equal(recap.rows[0]?.officeId, 'office-b');
  assert.equal(recap.rows[0]?.officeName, 'Kantor B');
});

test('isMissingOfficeIdColumnError identifies missing column codes without false positives', () => {
  assert.equal(
    isMissingOfficeIdColumnError({
      code: '42703',
      message: 'column employees.office_id does not exist',
    }),
    true
  );
  assert.equal(
    isMissingOfficeIdColumnError({
      code: 'PGRST204',
      message: "Could not find the 'office_id' column of 'employees'",
    }),
    true
  );
  assert.equal(
    isMissingOfficeIdColumnError({
      code: '23505',
      message: 'duplicate key value violates unique constraint',
    }),
    false
  );
});

import { validateNewAdminPassword } from '../src/lib/security/passwordPolicy';
import { extractBearerToken } from '../src/lib/security/bearerToken';
import { escapeIlikePattern } from '../src/lib/supabase/postgrestUtils';
import { paginateList, parseOptionalPagination } from '../src/lib/pagination';

test('validateNewAdminPassword enforces letter+digit mix and rejects weak defaults', () => {
  assert.equal(validateNewAdminPassword('1234567').valid, false);
  assert.equal(validateNewAdminPassword('12345678').valid, false);
  assert.equal(validateNewAdminPassword('abcdefgh').valid, false);
  assert.equal(validateNewAdminPassword('admin123').valid, false);
  assert.equal(validateNewAdminPassword('Password1').valid, false);
  assert.equal(validateNewAdminPassword('AdminBaru2026').valid, true);
  assert.equal(validateNewAdminPassword('GmmHr2026!').valid, true);
});

test('extractBearerToken and escapeIlikePattern handle standard edge cases', () => {
  assert.equal(
    extractBearerToken(
      new Request('https://example.test', {
        headers: { authorization: 'Bearer my-secret-token' },
      })
    ),
    'my-secret-token'
  );
  assert.equal(
    extractBearerToken(
      new Request('https://example.test', {
        headers: { authorization: 'bearer   lower_tok  ' },
      })
    ),
    'lower_tok'
  );
  assert.equal(extractBearerToken(new Request('https://example.test')), undefined);
  assert.equal(escapeIlikePattern('100%_a\\b'), '100\\%\\_a\\\\b');
});

test('parseOptionalPagination and paginateList preserve full list when disabled and slice cleanly when enabled', () => {
  const sample = [1, 2, 3, 4, 5];
  const disabled = parseOptionalPagination(new URLSearchParams());
  assert.equal(disabled.enabled, false);
  const resAll = paginateList(sample, disabled);
  assert.deepEqual(resAll.items, [1, 2, 3, 4, 5]);
  assert.equal(resAll.pagination.totalItems, 5);
  assert.equal(resAll.pagination.totalPages, 1);

  const page2 = parseOptionalPagination(new URLSearchParams('page=2&pageSize=2'));
  const resPage2 = paginateList(sample, page2);
  assert.deepEqual(resPage2.items, [3, 4]);
  assert.equal(resPage2.pagination.page, 2);
  assert.equal(resPage2.pagination.totalPages, 3);
  assert.equal(resPage2.pagination.hasNextPage, true);
  assert.equal(resPage2.pagination.hasPrevPage, true);

  const clamped = parseOptionalPagination(new URLSearchParams('page=99&pageSize=2'));
  const resClamped = paginateList(sample, clamped);
  assert.deepEqual(resClamped.items, [5]);
  assert.equal(resClamped.pagination.page, 3);
});

test('computeMonthlyRecap computes dailyTrend respecting officeFilter', () => {
  const recap = computeMonthlyRecap({
    month: '2026-12',
    todayStr: '2026-12-03',
    officeLocations: [
      {
        id: 'office-a',
        name: 'Kantor A',
        latitude: 1.18,
        longitude: 124.57,
        radiusMeters: 100,
        enabled: true,
      },
      {
        id: 'office-b',
        name: 'Kantor B',
        latitude: 0.74,
        longitude: 124.31,
        radiusMeters: 100,
        enabled: true,
      },
    ],
    holidays: [],
    employees: [
      {
        id: 'emp-a',
        full_name: 'Andi A',
        position: 'Staf',
        office_id: 'office-a',
        is_active: true,
        required_start_date: '2026-12-01',
      },
      {
        id: 'emp-b',
        full_name: 'Budi B',
        position: 'Staf',
        office_id: 'office-b',
        is_active: true,
        required_start_date: '2026-12-01',
      },
    ],
    monthLogs: [
      {
        employee_id: 'emp-a',
        attendance_date: '2026-12-01',
        check_in_at: '2026-12-01T00:50:00Z',
        check_in_photo_path: 'p1.jpg',
        check_in_latitude: 1.18,
        check_in_longitude: 124.57,
        status: 'present',
        check_in_late_minutes: 0,
        check_out_at: null,
        check_out_latitude: null,
        check_out_longitude: null,
        anomaly_note: null,
      },
      {
        employee_id: 'emp-b',
        attendance_date: '2026-12-01',
        check_in_at: '2026-12-01T01:20:00Z',
        check_in_photo_path: 'p2.jpg',
        check_in_latitude: 0.74,
        check_in_longitude: 124.31,
        status: 'late',
        check_in_late_minutes: 20,
        check_out_at: null,
        check_out_latitude: null,
        check_out_longitude: null,
        anomaly_note: null,
      },
    ],
    officeFilter: 'office-a',
  });

  const dec1 = recap.dailyTrend.find((d) => d.date === '2026-12-01');
  assert.ok(dec1);
  assert.equal(dec1.onTimeCount, 1);
  assert.equal(dec1.lateCount, 0);
  assert.equal(dec1.totalPresent, 1);
});

test('computeAttendanceTimeOverride recalculates checkOutStatus on checkout edits (BUG-07)', () => {
  const baseLog = {
    attendance_date: '2026-12-08',
    check_in_at: '2026-12-08T00:50:00Z',
    check_in_photo_path: 'p.webp',
    check_in_latitude: 1.18,
    check_in_longitude: 124.57,
    status: 'present' as const,
    check_out_at: '2026-12-08T08:00:00Z',
    check_out_status: 'early_leave' as const,
    check_out_latitude: 1.18,
    check_out_longitude: 124.57,
    anomaly_note: null,
  };

  const toOnTimeOut = computeAttendanceTimeOverride({
    existingLog: baseLog,
    checkInTime: '08:50',
    checkOutTime: '17:10',
    lateAfterTime: '09:00',
    checkOutStartTime: '17:00',
    defaultTimezone: 'Asia/Makassar',
    adminName: 'Admin HR',
  });
  assert.equal(toOnTimeOut.ok, true);
  if (toOnTimeOut.ok) {
    assert.equal(toOnTimeOut.checkOutStatus, 'manual_admin');
  }

  const toEarlyOut = computeAttendanceTimeOverride({
    existingLog: { ...baseLog, check_out_status: 'on_time' },
    checkInTime: '08:50',
    checkOutTime: '16:30',
    lateAfterTime: '09:00',
    checkOutStartTime: '17:00',
    defaultTimezone: 'Asia/Makassar',
    adminName: 'Admin HR',
  });
  assert.equal(toEarlyOut.ok, true);
  if (toEarlyOut.ok) {
    assert.equal(toEarlyOut.checkOutStatus, 'early_leave');
  }
});

test('isAllowedGoogleMapsUrl rejects userinfo credentials in URL (SEC-04)', () => {
  assert.equal(
    isAllowedGoogleMapsUrl('https://www.google.com/maps?q=1.18,124.57'),
    true
  );
  assert.equal(
    isAllowedGoogleMapsUrl('https://user:pass@www.google.com/maps/place/test'),
    false
  );
  assert.equal(
    isAllowedGoogleMapsUrl('https://token@maps.app.goo.gl/abc'),
    false
  );
});

test('ATTENDANCE_PROOF_SECRET signs proofs independently and preserves legacy fallback (SEC-05)', () => {
  const prevDedicated = process.env.ATTENDANCE_PROOF_SECRET;
  const prevService = process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'legacy-service-secret-1234567890';
    delete process.env.ATTENDANCE_PROOF_SECRET;

    const legacyToken = signEmployeeSessionToken({
      employeeId: '11111111-1111-4111-8111-111111111111',
      cookieHash: 'abcd1234efgh5678',
      exp: Date.now() + 60_000,
    });

    process.env.ATTENDANCE_PROOF_SECRET = 'dedicated-proof-secret-9876543210';
    const newToken = signEmployeeSessionToken({
      employeeId: '22222222-2222-4222-8222-222222222222',
      cookieHash: 'abcd1234efgh5678',
      exp: Date.now() + 60_000,
    });

    // Both new and existing 90-day legacy employee session cookies verify during rotation
    assert.equal(
      verifyEmployeeSessionToken(newToken, 'abcd1234efgh5678')?.employeeId,
      '22222222-2222-4222-8222-222222222222'
    );
    assert.equal(
      verifyEmployeeSessionToken(legacyToken, 'abcd1234efgh5678')?.employeeId,
      '11111111-1111-4111-8111-111111111111'
    );
  } finally {
    if (prevDedicated === undefined) delete process.env.ATTENDANCE_PROOF_SECRET;
    else process.env.ATTENDANCE_PROOF_SECRET = prevDedicated;
    if (prevService === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevService;
  }
});
