import { apiError, apiOk } from '@/lib/apiResponse';
import {
  hasActualCheckIn,
  hasActualCheckOut,
} from '@/lib/attendance/dailyState';
import {
  findHolidayOnDate,
} from '@/lib/attendance/policyConfig';
import {
  loadAttendancePolicy,
  saveAttendancePolicy,
} from '@/lib/attendance/policyStore';
import {
  getLocalDateTimeParts,
  getTimezoneShortLabel,
} from '@/lib/date/timeHelper';
import { sendWebPushReminder } from '@/lib/push/pushStore';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  buildDailyTelegramSummary,
  cleanupOldAttendancePhotos,
  isTelegramConfigured,
  isValidSecretToken,
  sendTelegramMessage,
} from '@/lib/telegram/bot';
import {
  getApprovedRecipientChatIds,
  loadTelegramConfig,
  saveTelegramConfig,
} from '@/lib/telegram/configStore';
import {
  evaluateDynamicScheduleDue,
  isScheduleDayActive,
  parseTimeToMinutes,
} from '@/lib/telegram/scheduleConfig';
import type { AttendanceLog } from '@/types/attendance';

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}

async function handleDispatch(request: Request) {
  const providedSecret = extractBearerToken(request);
  if (!isValidSecretToken(providedSecret, process.env.CRON_SECRET)) {
    return apiError('Akses ditolak. Token jadwal tidak valid.', 401);
  }

  try {
    const now = new Date();
    const [config, policy] = await Promise.all([
      loadTelegramConfig(),
      loadAttendancePolicy(),
    ]);

    let morningSent = 0;
    let eveningSent = 0;
    let cleanup = { scannedLogs: 0, removedFiles: 0 };
    let configDirty = false;
    let policyDirty = false;

    const tgCheck = isTelegramConfigured(config);
    const recipients = getApprovedRecipientChatIds(config);
    const due = evaluateDynamicScheduleDue(config, now);
    const tzLabel = getTimezoneShortLabel(config.timezone);
    const holidayToday = findHolidayOnDate(due.todayStr, policy.holidays);

    if (holidayToday) {
      return apiOk({
        date: due.todayStr,
        skippedHoliday: holidayToday.name,
        morningSent: 0,
        eveningSent: 0,
        pushMorningSent: 0,
        pushEveningSent: 0,
        cleanup,
      });
    }

    // 1. Pengiriman rekap Telegram otomatis (pagi & sore ringkas)
    if (tgCheck.configured && recipients.length > 0) {
      if (due.sendMorning) {
        const morningSummary = await buildDailyTelegramSummary(
          due.todayStr,
          'morning',
          config
        );
        const results = await Promise.all(
          recipients.map((chatId) =>
            sendTelegramMessage(chatId, morningSummary.text, {
              replyMarkup: morningSummary.replyMarkup,
            })
          )
        );
        const okCount = results.filter((r) => r.ok).length;
        if (okCount > 0) {
          config.lastMorningSentDate = due.todayStr;
          morningSent = okCount;
          configDirty = true;
        }
      }

      if (due.sendEvening) {
        const [eveningSummary, cleanupRes] = await Promise.all([
          buildDailyTelegramSummary(due.todayStr, 'evening', config),
          cleanupOldAttendancePhotos(policy.photoRetentionDays),
        ]);
        cleanup = cleanupRes;
        const results = await Promise.all(
          recipients.map((chatId) =>
            sendTelegramMessage(chatId, eveningSummary.text, {
              replyMarkup: eveningSummary.replyMarkup,
            })
          )
        );
        const okCount = results.filter((r) => r.ok).length;
        if (okCount > 0) {
          config.lastEveningSentDate = due.todayStr;
          eveningSent = okCount;
          configDirty = true;
        }
      }

      if (configDirty) {
        await saveTelegramConfig(config);
      }
    }

    // 2. Pengingat Web Push ke perangkat karyawan (independen dari Telegram)
    let pushMorningSent = 0;
    let pushEveningSent = 0;
    const { dateStr: pushTodayStr, timeSeconds: pushTimeSec } =
      getLocalDateTimeParts(now, config.timezone);
    const pushNowMins = Math.floor(pushTimeSec / 60);
    const dayActiveForPush = isScheduleDayActive(
      now,
      config.timezone,
      config.activeDays
    );

    if (policy.webPushEnabled && dayActiveForPush) {
      const morningPushMins = parseTimeToMinutes(policy.morningReminderTime);
      const eveningPushMins = parseTimeToMinutes(policy.eveningReminderTime);

      const morningPushDue =
        policy.lastMorningPushDate !== pushTodayStr &&
        morningPushMins !== null &&
        pushNowMins >= morningPushMins &&
        pushNowMins < morningPushMins + 90;

      const eveningPushDue =
        policy.lastEveningPushDate !== pushTodayStr &&
        eveningPushMins !== null &&
        pushNowMins >= eveningPushMins &&
        pushNowMins < eveningPushMins + 90;

      if (morningPushDue || eveningPushDue) {
        const adminClient = createAdminSupabaseClient();
        const { data: todayLogs } = await adminClient
          .from('attendance_logs')
          .select(
            'employee_id, status, check_in_photo_path, check_in_latitude, check_out_at, anomaly_note'
          )
          .eq('attendance_date', pushTodayStr);

        const logsList = (todayLogs ?? []) as Array<
          Pick<
            AttendanceLog,
            | 'employee_id'
            | 'status'
            | 'check_in_photo_path'
            | 'check_in_latitude'
            | 'check_out_at'
            | 'anomaly_note'
          >
        >;

        const checkedInIds = new Set<string>();
        const needCheckOutIds = new Set<string>();
        for (const l of logsList) {
          if (hasActualCheckIn(l)) {
            checkedInIds.add(l.employee_id);
            if (!hasActualCheckOut(l)) {
              needCheckOutIds.add(l.employee_id);
            }
          }
        }

        if (morningPushDue) {
          const pushRes = await sendWebPushReminder({
            title: `Pengingat Absen Masuk — ${policy.companyName}`,
            body: `Jangan lupa absen masuk sebelum pukul ${policy.lateAfterTime} ${tzLabel}.`,
            url: '/',
            tag: `absensi-morning-${pushTodayStr}`,
            excludeEmployeeIds: checkedInIds,
          });
          pushMorningSent = pushRes.sent;
          policy.lastMorningPushDate = pushTodayStr;
          policyDirty = true;
        }

        if (eveningPushDue) {
          const pushRes = await sendWebPushReminder({
            title: `Pengingat Absen Pulang — ${policy.companyName}`,
            body: `Sudah waktunya absen pulang (${policy.checkOutStartTime} ${tzLabel}). Buka aplikasi untuk absen pulang.`,
            url: '/',
            tag: `absensi-evening-${pushTodayStr}`,
            onlyEmployeeIds: needCheckOutIds,
          });
          pushEveningSent = pushRes.sent;
          policy.lastEveningPushDate = pushTodayStr;
          policyDirty = true;
        }

        if (policyDirty) {
          await saveAttendancePolicy(policy);
        }
      }
    }

    return apiOk({
      date: due.todayStr,
      morningSent,
      eveningSent,
      pushMorningSent,
      pushEveningSent,
      cleanup,
    });
  } catch (err) {
    console.error('Telegram dispatch error:', err);
    return apiError('Terjadi kesalahan saat menjalankan jadwal Telegram.', 500);
  }
}

export async function GET(request: Request) {
  return handleDispatch(request);
}

export async function POST(request: Request) {
  return handleDispatch(request);
}
