import {
  getDailyCompletionStatus,
  hasActualCheckIn,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import { STORAGE_BUCKET_NAME } from '@/lib/constants';
import {
  calculateWorkDurationMinutes,
  formatDateId,
  formatShortDateId,
  formatTimeId,
  formatWorkDurationId,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import { inferIndonesianTimezoneFromCoords } from '@/lib/date/timezoneHelper';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  getApprovedRecipientChatIds,
  loadTelegramConfig,
} from '@/lib/telegram/configStore';
import type { TelegramBotConfig } from '@/lib/telegram/scheduleConfig';
import {
  escapeTelegramHtml,
  isValidSecretToken,
  shiftIsoDateString,
  splitTelegramHtmlChunks,
  toTitleCaseName,
  toTitleCasePosition,
} from '@/lib/telegram/security';
import type {
  AdminDailyStats,
  AttendanceLog,
  EmployeePublic,
} from '@/types/attendance';

export {
  escapeTelegramHtml,
  isValidSecretToken,
  shiftIsoDateString,
  splitTelegramHtmlChunks,
  toTitleCaseName,
  toTitleCasePosition,
};

export type TelegramSummaryFilter =
  | 'all'
  | 'morning'
  | 'check_in_only'
  | 'absent';

export function isTelegramConfigured(config?: TelegramBotConfig): {
  configured: boolean;
  missing: string[];
} {
  const missing: string[] = [];
  if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) {
    missing.push('TELEGRAM_BOT_TOKEN');
  }

  const hasEnvRecipients = (process.env.TELEGRAM_HR_CHAT_ID ?? '')
    .split(/[\s,]+/)
    .some((id) => /^-?\d+$/.test(id.trim()));
  const hasConfigRecipients = config
    ? getApprovedRecipientChatIds(config).length > 0
    : false;

  if (!hasEnvRecipients && !hasConfigRecipients) {
    missing.push('TELEGRAM_HR_CHAT_ID');
  }

  return {
    configured: missing.length === 0,
    missing,
  };
}

export async function sendTelegramMessage(
  chatId: string,
  htmlText: string
): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN belum dikonfigurasi.' };
  }

  const chunks = splitTelegramHtmlChunks(htmlText, 3800);
  if (chunks.length === 0) {
    return { ok: false, error: 'Pesan Telegram kosong.' };
  }

  for (const chunk of chunks) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(
        `https://api.telegram.org/bot${token}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: chunk,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
          }),
          signal: controller.signal,
          cache: 'no-store',
        }
      );

      const json = (await res.json()) as {
        ok?: boolean;
        description?: string;
      };
      if (!res.ok || !json.ok) {
        return {
          ok: false,
          error: json.description ?? `Telegram HTTP ${res.status}`,
        };
      }
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Gagal menghubungi Telegram API.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: true };
}

function formatComparisonDelta(todayCount: number, prevCount: number): string {
  const diff = todayCount - prevCount;
  if (diff > 0) return `+${diff} vs kemarin`;
  if (diff < 0) return `${diff} vs kemarin`;
  return 'Sama dengan kemarin';
}

export async function buildDailyTelegramSummary(
  targetDateStr?: string,
  filter: TelegramSummaryFilter = 'all',
  configOverride?: TelegramBotConfig
): Promise<{ date: string; text: string; stats: AdminDailyStats }> {
  const config = configOverride ?? (await loadTelegramConfig());
  const fallbackTimezone = config.timezone;
  const dateStr =
    targetDateStr && /^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)
      ? targetDateStr
      : getLocalDateTimeParts(new Date(), fallbackTimezone).dateStr;
  const prevDateStr = shiftIsoDateString(dateStr, -1);

  const adminClient = createAdminSupabaseClient();
  const [empRes, logRes, prevLogRes] = await Promise.all([
    adminClient
      .from('employees')
      .select('id, full_name, position, is_active')
      .order('full_name', { ascending: true }),
    adminClient
      .from('attendance_logs')
      .select('*')
      .eq('attendance_date', dateStr),
    adminClient
      .from('attendance_logs')
      .select(
        'employee_id, status, check_in_photo_path, check_in_latitude, check_out_at, anomaly_note'
      )
      .eq('attendance_date', prevDateStr),
  ]);

  if (empRes.error || logRes.error) {
    throw new Error('Gagal membaca data absensi untuk ringkasan Telegram.');
  }

  const allEmployees = (empRes.data ?? []) as Array<
    EmployeePublic & { is_active: boolean }
  >;
  const activeEmployees = allEmployees.filter((e) => e.is_active);
  const empMap = new Map<string, EmployeePublic>();
  for (const e of allEmployees) {
    empMap.set(e.id, {
      id: e.id,
      full_name: e.full_name,
      position: e.position,
    });
  }

  const logByEmpId = new Map<string, AttendanceLog>();
  for (const log of (logRes.data ?? []) as AttendanceLog[]) {
    logByEmpId.set(log.employee_id, log);
  }

  const yesterdayCheckInIds = new Set<string>();
  if (!prevLogRes.error && prevLogRes.data) {
    for (const prev of prevLogRes.data as Array<
      Pick<
        AttendanceLog,
        | 'employee_id'
        | 'status'
        | 'check_in_photo_path'
        | 'check_in_latitude'
        | 'check_out_at'
        | 'anomaly_note'
      >
    >) {
      if (hasActualCheckIn(prev)) {
        yesterdayCheckInIds.add(prev.employee_id);
      }
    }
  }

  const targetEmployees: EmployeePublic[] = activeEmployees.map((e) => ({
    id: e.id,
    full_name: e.full_name,
    position: e.position,
  }));
  const activeSet = new Set(targetEmployees.map((e) => e.id));
  for (const log of logByEmpId.values()) {
    if (!activeSet.has(log.employee_id)) {
      targetEmployees.push(
        empMap.get(log.employee_id) ?? {
          id: log.employee_id,
          full_name: 'Anggota Nonaktif',
          position: '-',
        }
      );
    }
  }

  const items = targetEmployees.map((employee) => {
    const log = logByEmpId.get(employee.id) ?? null;
    const status = getDailyCompletionStatus(log);
    const inTz = log
      ? (inferIndonesianTimezoneFromCoords(
          log.check_in_latitude,
          log.check_in_longitude
        ) ?? fallbackTimezone)
      : fallbackTimezone;
    const outTz = log
      ? (inferIndonesianTimezoneFromCoords(
          log.check_out_latitude,
          log.check_out_longitude
        ) ?? inTz)
      : fallbackTimezone;
    return {
      employee,
      nameDisplay: escapeTelegramHtml(toTitleCaseName(employee.full_name)),
      posDisplay: escapeTelegramHtml(toTitleCasePosition(employee.position)),
      log,
      status,
      inTz,
      outTz,
      checkedInYesterday: yesterdayCheckInIds.has(employee.id),
    };
  });

  const stats: AdminDailyStats = {
    totalActiveEmployees: activeEmployees.length,
    completeCount: items.filter((i) => i.status === 'complete').length,
    checkInOnlyCount: items.filter((i) => i.status === 'check_in_only').length,
    checkOutOnlyCount: items.filter((i) => i.status === 'check_out_only').length,
    absentCount: items.filter((i) => i.status === 'absent').length,
  };

  const fullDateLabel = escapeTelegramHtml(
    formatDateId(`${dateStr}T12:00:00Z`, 'UTC')
  );
  const prevShortDate = escapeTelegramHtml(formatShortDateId(prevDateStr));
  const morningHeader = escapeTelegramHtml(config.morningTitle);
  const eveningHeader = escapeTelegramHtml(config.eveningTitle);
  const lines: string[] = [];

  if (filter === 'morning') {
    const checkedInItems = items
      .filter((i) => i.log !== null && !isCheckOutOnlyLog(i.log))
      .sort(
        (a, b) =>
          new Date(a.log!.check_in_at).getTime() -
          new Date(b.log!.check_in_at).getTime()
      );
    const absentItems = items.filter((i) => i.status === 'absent');
    const attendancePct =
      stats.totalActiveEmployees > 0
        ? Math.min(
            100,
            Math.round((checkedInItems.length / stats.totalActiveEmployees) * 100)
          )
        : 0;
    const deltaText = formatComparisonDelta(
      checkedInItems.length,
      yesterdayCheckInIds.size
    );

    lines.push(`<b>${morningHeader}</b>`);
    lines.push(fullDateLabel);
    lines.push('');
    lines.push('<b>Ringkasan</b>');
    lines.push(
      `• Sudah Masuk: <b>${checkedInItems.length} / ${stats.totalActiveEmployees}</b> (${attendancePct}%)`
    );
    lines.push(`• Belum Absen: <b>${absentItems.length}</b>`);
    if (config.includeYesterdayComparison) {
      lines.push(
        `• Perbandingan (${prevShortDate}): <b>${checkedInItems.length}</b> vs <b>${yesterdayCheckInIds.size}</b> (${deltaText})`
      );
    }
    lines.push('');
    lines.push(`<b>Sudah Masuk (${checkedInItems.length})</b>`);
    if (checkedInItems.length === 0) {
      lines.push('Belum ada anggota yang absen masuk hari ini.');
    } else {
      checkedInItems.forEach((item, idx) => {
        const masuk = formatTimeId(item.log!.check_in_at, item.inTz, true);
        lines.push(
          `${idx + 1}. <b>${item.nameDisplay}</b> — <code>${masuk}</code>\n   <i>${item.posDisplay}</i>`
        );
      });
    }

    lines.push('');
    lines.push(`<b>Belum Absen Pagi Ini (${absentItems.length})</b>`);
    if (absentItems.length === 0) {
      lines.push('Semua anggota aktif sudah absen masuk.');
    } else {
      absentItems.forEach((item, idx) => {
        const prevTag =
          config.includeYesterdayComparison && item.checkedInYesterday
            ? ' <i>(Kemarin Hadir)</i>'
            : '';
        lines.push(
          `${idx + 1}. <b>${item.nameDisplay}</b> — <i>${item.posDisplay}</i>${prevTag}`
        );
      });
    }
  } else if (filter === 'check_in_only') {
    const pendingOut = items.filter((i) => i.status === 'check_in_only');
    lines.push('<b>BELUM ABSEN PULANG</b>');
    lines.push(fullDateLabel);
    lines.push(`Jumlah: <b>${pendingOut.length}</b> orang\n`);
    if (pendingOut.length === 0) {
      lines.push('Semua anggota yang masuk sudah melakukan absen pulang.');
    } else {
      pendingOut.forEach((item, idx) => {
        const masuk = formatTimeId(item.log!.check_in_at, item.inTz, true);
        lines.push(
          `${idx + 1}. <b>${item.nameDisplay}</b> — Masuk <code>${masuk}</code>\n   <i>${item.posDisplay}</i>`
        );
      });
    }
  } else if (filter === 'absent') {
    const absentItems = items.filter((i) => i.status === 'absent');
    lines.push('<b>BELUM ABSEN HARI INI</b>');
    lines.push(fullDateLabel);
    lines.push(`Jumlah: <b>${absentItems.length}</b> orang\n`);
    if (absentItems.length === 0) {
      lines.push('Seluruh anggota aktif sudah tercatat absensinya hari ini.');
    } else {
      absentItems.forEach((item, idx) => {
        const prevTag =
          config.includeYesterdayComparison && item.checkedInYesterday
            ? ' <i>(Kemarin Hadir)</i>'
            : '';
        lines.push(
          `${idx + 1}. <b>${item.nameDisplay}</b>\n   <i>${item.posDisplay}</i>${prevTag}`
        );
      });
    }
  } else {
    const completeItems = items.filter((i) => i.status === 'complete');
    const checkInOnlyItems = items.filter((i) => i.status === 'check_in_only');
    const checkOutOnlyItems = items.filter(
      (i) => i.status === 'check_out_only'
    );
    const absentItems = items.filter((i) => i.status === 'absent');
    const totalPresentToday =
      completeItems.length + checkInOnlyItems.length + checkOutOnlyItems.length;
    const deltaText = formatComparisonDelta(
      totalPresentToday,
      yesterdayCheckInIds.size
    );

    lines.push(`<b>${eveningHeader}</b>`);
    lines.push(fullDateLabel);
    lines.push('');
    lines.push('<b>Ringkasan</b>');
    if (config.includeYesterdayComparison) {
      lines.push(
        `• Total Hadir: <b>${totalPresentToday} / ${stats.totalActiveEmployees}</b> (${prevShortDate}: <b>${yesterdayCheckInIds.size}</b>, ${deltaText})`
      );
    } else {
      lines.push(
        `• Total Hadir: <b>${totalPresentToday} / ${stats.totalActiveEmployees}</b>`
      );
    }
    lines.push(`• Lengkap (Masuk &amp; Pulang): <b>${stats.completeCount}</b>`);
    lines.push(`• Belum Pulang: <b>${stats.checkInOnlyCount}</b>`);
    if (stats.checkOutOnlyCount > 0) {
      lines.push(`• Pulang Tanpa Masuk: <b>${stats.checkOutOnlyCount}</b>`);
    }
    lines.push(`• Belum Absen: <b>${stats.absentCount}</b>`);

    if (completeItems.length > 0) {
      lines.push('');
      lines.push(`<b>Lengkap (${completeItems.length})</b>`);
      completeItems.forEach((item, idx) => {
        const inStr = formatTimeId(item.log!.check_in_at, item.inTz, true);
        const outStr = formatTimeId(item.log!.check_out_at, item.outTz, true);
        const mins = calculateWorkDurationMinutes(
          item.log!.check_in_at,
          item.log!.check_out_at
        );
        const durText = mins !== null ? ` (${formatWorkDurationId(mins)})` : '';
        lines.push(
          `${idx + 1}. <b>${item.nameDisplay}</b>\n   <i>${item.posDisplay}</i> • <code>${inStr} → ${outStr}</code>${durText}`
        );
      });
    }

    if (checkInOnlyItems.length > 0) {
      lines.push('');
      lines.push(`<b>Belum Pulang (${checkInOnlyItems.length})</b>`);
      checkInOnlyItems.forEach((item, idx) => {
        const inStr = formatTimeId(item.log!.check_in_at, item.inTz, true);
        lines.push(
          `${idx + 1}. <b>${item.nameDisplay}</b>\n   <i>${item.posDisplay}</i> • Masuk <code>${inStr}</code>`
        );
      });
    }

    if (checkOutOnlyItems.length > 0) {
      lines.push('');
      lines.push(`<b>Pulang Tanpa Masuk (${checkOutOnlyItems.length})</b>`);
      checkOutOnlyItems.forEach((item, idx) => {
        const outStr = formatTimeId(item.log!.check_out_at, item.outTz, true);
        lines.push(
          `${idx + 1}. <b>${item.nameDisplay}</b>\n   <i>${item.posDisplay}</i> • Pulang <code>${outStr}</code>`
        );
      });
    }

    if (absentItems.length > 0) {
      lines.push('');
      lines.push(`<b>Belum Absen (${absentItems.length})</b>`);
      absentItems.forEach((item, idx) => {
        const prevTag =
          config.includeYesterdayComparison && item.checkedInYesterday
            ? ' <i>(Kemarin Hadir)</i>'
            : '';
        lines.push(
          `${idx + 1}. <b>${item.nameDisplay}</b>\n   <i>${item.posDisplay}</i>${prevTag}`
        );
      });
    }
  }

  const footer = config.customFooterNote.trim();
  if (footer) {
    lines.push('');
    lines.push(`<i>${escapeTelegramHtml(footer)}</i>`);
  }

  return {
    date: dateStr,
    text: lines.join('\n'),
    stats,
  };
}

/**
 * Menghapus file foto lama di bucket attendance-photos (> retentionDays) agar kuota Storage tetap aman,
 * sementara catatan jam & koordinat pada attendance_logs tetap tersimpan utuh.
 */
export async function cleanupOldAttendancePhotos(
  retentionDays = 90
): Promise<{ scannedLogs: number; removedFiles: number }> {
  const cutoffDate = new Date(Date.now() - retentionDays * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const adminClient = createAdminSupabaseClient();
  const { data: oldLogs, error } = await adminClient
    .from('attendance_logs')
    .select('id, check_in_photo_path, check_out_photo_path')
    .lt('attendance_date', cutoffDate)
    .or('check_in_photo_path.not.is.null,check_out_photo_path.not.is.null')
    .limit(200);

  if (error || !oldLogs || oldLogs.length === 0) {
    return { scannedLogs: 0, removedFiles: 0 };
  }

  const pathsToDelete: string[] = [];
  const logIds: string[] = [];

  for (const row of oldLogs as Array<{
    id: string;
    check_in_photo_path: string | null;
    check_out_photo_path: string | null;
  }>) {
    logIds.push(row.id);
    if (row.check_in_photo_path) pathsToDelete.push(row.check_in_photo_path);
    if (row.check_out_photo_path) pathsToDelete.push(row.check_out_photo_path);
  }

  if (pathsToDelete.length > 0) {
    await adminClient.storage.from(STORAGE_BUCKET_NAME).remove(pathsToDelete);
  }

  await adminClient
    .from('attendance_logs')
    .update({ check_in_photo_path: null, check_out_photo_path: null })
    .in('id', logIds);

  return {
    scannedLogs: logIds.length,
    removedFiles: pathsToDelete.length,
  };
}
