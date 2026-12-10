import { apiError } from '@/lib/apiResponse';
import { hasActualCheckIn, hasActualCheckOut } from '@/lib/attendance/dailyState';
import { findHolidayOnDate } from '@/lib/attendance/policyConfig';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { getTimezoneShortLabel } from '@/lib/date/timeHelper';
import { dispatchRecipients, emptyReport } from '@/lib/notifications/delivery';
import { notificationLedger } from '@/lib/notifications/ledger';
import { filterPushTargets, loadPushSubscribers, preparePushReminder } from '@/lib/push/pushStore';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { buildDailyTelegramSummary, isValidSecretToken, sendTelegramMessage } from '@/lib/telegram/bot';
import { getApprovedRecipientChatIds, loadTelegramConfig } from '@/lib/telegram/configStore';
import { evaluateDynamicScheduleDue, isScheduleDayActive, parseTimeToMinutes } from '@/lib/telegram/scheduleConfig';

type Period = 'morning' | 'evening';
type Report = ReturnType<typeof emptyReport>;

async function runSlot(due: boolean, run: () => Promise<Report>): Promise<Report> {
  if (!due) return emptyReport('not_due');
  try {
    return await run();
  } catch {
    return emptyReport('error');
  }
}

async function loadPushAudience(date: string) {
  const subscribers = await loadPushSubscribers();
  const employeeIds = [...new Set(subscribers.flatMap(s => s.employeeId ? [s.employeeId] : []))];
  const checkedIn = new Set<string>();
  const needsCheckOut = new Set<string>();
  if (employeeIds.length) {
    // At most one daily row per subscribed employee. Don't silently interpret
    // a failed/truncated attendance query as "nobody has checked in".
    const { data, count, error } = await createAdminSupabaseClient().from('attendance_logs')
      .select('employee_id, status, check_in_photo_path, check_in_latitude, check_out_at, anomaly_note', { count: 'exact' })
      .eq('attendance_date', date).in('employee_id', employeeIds);
    if (error || !data || count !== data.length) throw new Error('Push targeting unavailable');
    for (const log of data) {
      if (hasActualCheckIn(log)) {
        checkedIn.add(log.employee_id);
        if (!hasActualCheckOut(log)) needsCheckOut.add(log.employee_id);
      }
    }
  }
  return {
    morning: filterPushTargets(subscribers, { excludeEmployeeIds: checkedIn }),
    evening: filterPushTargets(subscribers, { onlyEmployeeIds: needsCheckOut }),
  };
}

async function handleDispatch(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!isValidSecretToken(token, process.env.CRON_SECRET)) {
    return apiError('Akses ditolak. Token jadwal tidak valid.', 401);
  }
  try {
    const now = new Date();
    const [config, policy] = await Promise.all([
      loadTelegramConfig({ bypassCache: true }), loadAttendancePolicy({ strictRead: true }),
    ]);
    const due = evaluateDynamicScheduleDue(config, now);
    const date = due.todayStr;
    const holiday = findHolidayOnDate(date, policy.holidays);
    const recipients = [...new Set(getApprovedRecipientChatIds(config))];
    function telegram(period: Period, isDue: boolean) {
      return runSlot(!holiday && isDue, async () => {
        if (!recipients.length) return emptyReport('no_targets');
        const { text, replyMarkup } = await buildDailyTelegramSummary(date, period, config);
        return dispatchRecipients(notificationLedger, date, `telegram_${period}`, recipients,
          id => id, id => sendTelegramMessage(id, text, { replyMarkup }));
      });
    }

    const pushEnabled = !holiday && policy.webPushEnabled &&
      isScheduleDayActive(now, config.timezone, config.activeDays);
    const tz = getTimezoneShortLabel(config.timezone);
    let audience: ReturnType<typeof loadPushAudience> | undefined;
    function push(period: Period, time: string, legacySentDate: string | null) {
      const start = parseTimeToMinutes(time);
      return runSlot(pushEnabled && legacySentDate !== date && start !== null &&
        due.nowMinutes >= start && due.nowMinutes < start + 90, async () => {
        audience ??= loadPushAudience(date);
        const targets = (await audience)[period];
        if (!targets.length) return emptyReport('no_targets');
        const morning = period === 'morning';
        const send = await preparePushReminder({
          title: `Pengingat Absen ${morning ? 'Masuk' : 'Pulang'} — ${policy.companyName}`,
          body: morning ? `Jangan lupa absen masuk sebelum pukul ${policy.lateAfterTime} ${tz}.`
            : `Sudah waktunya absen pulang (${policy.checkOutStartTime} ${tz}). Buka aplikasi untuk absen pulang.`,
          tag: `absensi-${period}-${date}`,
        });
        return dispatchRecipients(notificationLedger, date, `push_${period}`, targets, sub => sub.endpoint, send);
      });
    }

    // Read legacy dates for the cutover day, never write global sent markers.
    const [telegramMorning, telegramEvening, pushMorning, pushEvening] = await Promise.all([
      telegram('morning', due.sendMorning), telegram('evening', due.sendEvening),
      push('morning', policy.morningReminderTime, policy.lastMorningPushDate),
      push('evening', policy.eveningReminderTime, policy.lastEveningPushDate),
    ]);
    const deliveries = { telegramMorning, telegramEvening, pushMorning, pushEvening };
    const degraded = Object.values(deliveries).some(r => r.errors || r.failed || r.unknown);
    return Response.json({
      success: !degraded,
      data: {
        date, ...(holiday ? { skippedHoliday: holiday.name } : {}),
        morningSent: telegramMorning.sent, eveningSent: telegramEvening.sent,
        pushMorningSent: pushMorning.sent, pushEveningSent: pushEvening.sent, deliveries,
      },
    }, { status: degraded ? 503 : 200, headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return apiError('Terjadi kesalahan saat menjalankan jadwal Telegram.', 500);
  }
}

export async function GET(request: Request) { return handleDispatch(request); }
export async function POST(request: Request) { return handleDispatch(request); }
