import {
  getDailyCompletionStatus,
  isCheckOutOnlyLog,
} from '@/lib/attendance/dailyState';
import { fetchLatestEmployeeOffices } from '@/lib/attendance/employeeOfficeHistory';
import { loadAttendancePolicy } from '@/lib/attendance/policyStore';
import { formatLateMinutes, recordedLateness } from '@/lib/attendance/recordedLateness';
import {
  calculateWorkDurationMinutes,
  formatDateId,
  formatTimeId,
  formatWorkDurationId,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import { inferIndonesianTimezoneFromCoords } from '@/lib/date/timezoneHelper';
import { resolveOfficeForLog } from '@/lib/geo/geofence';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { isMissingOfficeIdColumnError } from '@/lib/supabase/employeeOfficeColumn';
import { fetchAllRows } from '@/lib/supabase/pagination';
import {
  getApprovedRecipientChatIds,
  loadTelegramConfig,
} from '@/lib/telegram/configStore';
import { sendTelegramMessage } from '@/lib/telegram/sendMessage';
import {
  buildTelegramSummaryKeyboard,
  type TelegramBotConfig,
  type TelegramInlineKeyboardMarkup,
  type TelegramOfficeKeyboardOptions,
  type TelegramSummaryFilter,
} from '@/lib/telegram/scheduleConfig';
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
  sendTelegramMessage,
  buildTelegramSummaryKeyboard,
  escapeTelegramHtml,
  isValidSecretToken,
  shiftIsoDateString,
  splitTelegramHtmlChunks,
  toTitleCaseName,
  toTitleCasePosition,
};
export type { TelegramInlineKeyboardMarkup, TelegramSummaryFilter };

const TELEGRAM_DIVIDER = '──────────────';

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

export async function editTelegramMessage(
  chatId: string,
  messageId: number,
  htmlText: string,
  replyMarkup?: TelegramInlineKeyboardMarkup
): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN belum dikonfigurasi.' };
  }

  const chunks = splitTelegramHtmlChunks(htmlText, 3800);
  if (chunks.length !== 1) {
    return sendTelegramMessage(chatId, htmlText, { replyMarkup });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${token}/editMessageText`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          message_id: messageId,
          text: chunks[0],
          parse_mode: 'HTML',
          disable_web_page_preview: true,
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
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
      if (json.description?.toLowerCase().includes('message is not modified')) {
        return { ok: true };
      }
      return {
        ok: false,
        error: json.description ?? `Telegram HTTP ${res.status}`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error ? err.message : 'Gagal memperbarui pesan Telegram.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string
): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return;

  try {
    await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        ...(text ? { text } : {}),
      }),
      signal: AbortSignal.timeout(4000),
      cache: 'no-store',
    });
  } catch {
    // Abaikan timeout answerCallbackQuery
  }
}

function wrapExpandableIfLong(entryLines: string[]): string[] {
  if (entryLines.length <= 5) {
    return entryLines;
  }
  return [
    '<blockquote expandable>' + entryLines.join('\n') + '</blockquote>',
  ];
}

export async function buildDailyTelegramSummary(
  targetDateStr?: string,
  filter: TelegramSummaryFilter = 'all',
  configOverride?: TelegramBotConfig,
  options?: { returnFilter?: 'morning' | 'evening'; officeIndex?: number | null }
): Promise<{
  date: string;
  text: string;
  stats: AdminDailyStats;
  replyMarkup: TelegramInlineKeyboardMarkup;
}> {
  const [config, policy] = await Promise.all([
    configOverride ? Promise.resolve(configOverride) : loadTelegramConfig(),
    loadAttendancePolicy(),
  ]);
  const fallbackTimezone = config.timezone;
  const dateStr =
    targetDateStr && /^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)
      ? targetDateStr
      : getLocalDateTimeParts(new Date(), fallbackTimezone).dateStr;
  const historyFromDate = shiftIsoDateString(dateStr, -60);

  const adminClient = createAdminSupabaseClient();
  const fetchEmployeesForTelegram = async () => {
    const primary = await fetchAllRows<
      EmployeePublic & { is_active: boolean; office_id?: string | null }
    >((from, to) =>
      adminClient
        .from('employees')
        .select('id, full_name, position, office_id, is_active')
        .order('full_name', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (primary.error && isMissingOfficeIdColumnError(primary.error)) {
      return fetchAllRows<
        EmployeePublic & { is_active: boolean; office_id?: string | null }
      >((from, to) =>
        adminClient
          .from('employees')
          .select('id, full_name, position, is_active')
          .order('full_name', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      );
    }
    return primary;
  };

  const [empRes, logRes, historyOfficesRes] = await Promise.all([
    fetchEmployeesForTelegram(),
    fetchAllRows<AttendanceLog>((from, to) =>
      adminClient
        .from('attendance_logs')
        .select('*')
        .eq('attendance_date', dateStr)
        .order('updated_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchLatestEmployeeOffices(
      adminClient,
      historyFromDate,
      dateStr,
      policy.officeLocations
    ),
  ]);

  if (empRes.error || logRes.error) {
    throw new Error('Gagal membaca data absensi untuk ringkasan Telegram.');
  }

  const lastKnownOfficeByEmpId = historyOfficesRes.officesByEmpId;

  const officeNameById = new Map(
    policy.officeLocations.map((o) => [o.id, o.name])
  );

  const allEmployees = empRes.data;
  const activeEmployees = allEmployees.filter((e) => e.is_active);
  const empMap = new Map<string, EmployeePublic>();
  for (const e of allEmployees) {
    const validOfficeId =
      e.office_id && officeNameById.has(e.office_id) ? e.office_id : null;
    empMap.set(e.id, {
      id: e.id,
      full_name: e.full_name,
      position: e.position,
      office_id: validOfficeId,
    });
  }

  const logByEmpId = new Map<string, AttendanceLog>();
  for (const log of logRes.data) {
    logByEmpId.set(log.employee_id, log);
  }

  const targetEmployees: EmployeePublic[] = activeEmployees.map((e) => ({
    id: e.id,
    full_name: e.full_name,
    position: e.position,
    office_id: e.office_id && officeNameById.has(e.office_id) ? e.office_id : null,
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

  const allItems = targetEmployees.map((employee) => {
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

    const checkOutOnly = log ? isCheckOutOnlyLog(log) : false;
    const isManualAdmin = log?.status === 'manual_admin' && !checkOutOnly;
    const { isLate, lateMinutes } = recordedLateness(log);
    const matchedOffice =
      resolveOfficeForLog(log, policy.officeLocations) ??
      (employee.office_id && officeNameById.has(employee.office_id)
        ? {
            officeId: employee.office_id,
            officeName: officeNameById.get(employee.office_id)!,
          }
        : null) ??
      lastKnownOfficeByEmpId.get(employee.id) ??
      null;

    return {
      employee,
      isActiveEmployee: activeSet.has(employee.id),
      nameDisplay: escapeTelegramHtml(toTitleCaseName(employee.full_name)),
      posDisplay: escapeTelegramHtml(toTitleCasePosition(employee.position)),
      log,
      status,
      inTz,
      outTz,
      isManualAdmin,
      isLate,
      lateMinutes,
      officeId: matchedOffice?.officeId ?? null,
      officeName: matchedOffice?.officeName ?? null,
    };
  });

  const requestedOfficeIdx =
    typeof options?.officeIndex === 'number' &&
    options.officeIndex >= 0 &&
    options.officeIndex < policy.officeLocations.length
      ? options.officeIndex
      : null;
  const selectedOffice =
    requestedOfficeIdx !== null
      ? policy.officeLocations[requestedOfficeIdx]!
      : null;

  const items = selectedOffice
    ? allItems.filter((item) => item.officeId === selectedOffice.id)
    : allItems;

  const scopedActiveCount = selectedOffice
    ? items.filter((i) => i.isActiveEmployee).length
    : activeEmployees.length;

  const lateItems = items
    .filter((i) => i.isLate && i.log)
    .sort((a, b) => (b.lateMinutes ?? -1) - (a.lateMinutes ?? -1));

  const stats: AdminDailyStats = {
    totalActiveEmployees: scopedActiveCount,
    completeCount: items.filter((i) => i.status === 'complete').length,
    checkInOnlyCount: items.filter((i) => i.status === 'check_in_only').length,
    checkOutOnlyCount: items.filter((i) => i.status === 'check_out_only').length,
    absentCount: items.filter((i) => i.status === 'absent').length,
    lateCount: lateItems.length,
  };

  const fullDateLabel = escapeTelegramHtml(
    formatDateId(`${dateStr}T12:00:00Z`, 'UTC')
  );
  const officeTitleSuffix = selectedOffice
    ? ` · ${escapeTelegramHtml(selectedOffice.name)}`
    : '';
  const morningHeader = `${escapeTelegramHtml(config.morningTitle)}${officeTitleSuffix}`;
  const eveningHeader = `${escapeTelegramHtml(config.eveningTitle)}${officeTitleSuffix}`;
  const hasMultipleOffices = policy.officeLocations.length >= 2;
  const showOfficeBreakdown = !selectedOffice && hasMultipleOffices;
  const formatShortOfficeTag = (officeName: string | null) => {
    if (!showOfficeBreakdown || !officeName) return '';
    const shortName = officeName.replace(/^kantor\s+/i, '').trim() || officeName;
    return ` (${escapeTelegramHtml(shortName)})`;
  };
  const appendPerOfficeSummary = (mode: 'morning' | 'evening') => {
    if (!showOfficeBreakdown) return;
    lines.push('');
    lines.push('<b>📍 Per Kantor</b>');
    for (const office of policy.officeLocations) {
      const officeItems = allItems.filter((i) => i.officeId === office.id);
      const total = officeItems.length;
      if (mode === 'morning') {
        const checkedIn = officeItems.filter(
          (i) => i.log !== null && !isCheckOutOnlyLog(i.log)
        ).length;
        const late = officeItems.filter((i) => i.isLate).length;
        const lateTxt = late > 0 ? `, ${late} terlambat` : '';
        lines.push(
          `• ${escapeTelegramHtml(office.name)}: <b>${checkedIn}/${total}</b> masuk${lateTxt}`
        );
      } else {
        const complete = officeItems.filter(
          (i) => i.status === 'complete'
        ).length;
        const pendingOut = officeItems.filter(
          (i) => i.status === 'check_in_only'
        ).length;
        const pendingTxt = pendingOut > 0 ? `, ${pendingOut} blm pulang` : '';
        lines.push(
          `• ${escapeTelegramHtml(office.name)}: <b>${complete}/${total}</b> pulang${pendingTxt}`
        );
      }
    }
    const unassignedItems = allItems.filter((i) => !i.officeId);
    if (unassignedItems.length > 0) {
      const unassignedPresent = unassignedItems.filter(
        (i) => i.status !== 'absent'
      ).length;
      lines.push(
        `• Belum Ada Riwayat Lokasi: <b>${unassignedPresent}/${unassignedItems.length}</b>`
      );
    }
  };
  const lines: string[] = [];

  if (filter === 'morning') {
    const checkedInItems = items.filter(
      (i) => i.log !== null && !isCheckOutOnlyLog(i.log)
    );
    const onTimeCount = checkedInItems.filter((i) => !i.isLate).length;
    const absentItems = items.filter((i) => i.status === 'absent');
    const latenessDetail =
      checkedInItems.length === 0
        ? ''
        : lateItems.length === 0
          ? ' (semua tepat waktu)'
          : ` (${onTimeCount} tepat waktu, ${lateItems.length} terlambat)`;

    lines.push(`<b>${morningHeader}</b>`);
    lines.push(fullDateLabel);
    lines.push(TELEGRAM_DIVIDER);
    lines.push(
      `Masuk: <b>${checkedInItems.length}/${stats.totalActiveEmployees}</b>${latenessDetail}`
    );
    lines.push(`Belum Absen: <b>${absentItems.length}</b>`);
    appendPerOfficeSummary('morning');

    if (lateItems.length === 0 && absentItems.length === 0) {
      lines.push('');
      lines.push('✅ Semua karyawan sudah absen masuk tepat waktu.');
    } else {
      if (lateItems.length > 0) {
        lines.push('');
        lines.push(`<b>⚠️ Terlambat (${lateItems.length})</b>`);
        const lateEntries = lateItems.map((item, idx) => {
          const masuk = formatTimeId(item.log!.check_in_at, item.inTz, true);
          const mLabel = ` (${formatLateMinutes(item.lateMinutes)})`;
          return `${idx + 1}. <b>${item.nameDisplay}</b>${formatShortOfficeTag(item.officeName)} — <code>${masuk}</code>${mLabel}`;
        });
        lines.push(...wrapExpandableIfLong(lateEntries));
      }

      if (absentItems.length > 0) {
        lines.push('');
        lines.push(`<b>❌ Belum Absen (${absentItems.length})</b>`);
        const absentEntries = absentItems.map(
          (item, idx) =>
            `${idx + 1}. <b>${item.nameDisplay}</b>${formatShortOfficeTag(item.officeName)}`
        );
        lines.push(...wrapExpandableIfLong(absentEntries));
      }
    }
  } else if (filter === 'evening') {
    const checkInOnlyItems = items.filter((i) => i.status === 'check_in_only');
    const checkOutOnlyItems = items.filter(
      (i) => i.status === 'check_out_only'
    );
    const absentItems = items.filter((i) => i.status === 'absent');

    lines.push(`<b>${eveningHeader}</b>`);
    lines.push(fullDateLabel);
    lines.push(TELEGRAM_DIVIDER);
    lines.push(
      `Sudah Pulang: <b>${stats.completeCount}/${stats.totalActiveEmployees}</b>`
    );
    lines.push(
      `Belum Pulang: <b>${stats.checkInOnlyCount}</b> · Belum Absen: <b>${stats.absentCount}</b>`
    );
    if (lateItems.length > 0) {
      lines.push(`Terlambat: <b>${lateItems.length}</b>`);
    }
    if (checkOutOnlyItems.length > 0) {
      lines.push(`Pulang Tanpa Masuk: <b>${checkOutOnlyItems.length}</b>`);
    }
    appendPerOfficeSummary('evening');

    if (
      lateItems.length === 0 &&
      checkInOnlyItems.length === 0 &&
      checkOutOnlyItems.length === 0 &&
      absentItems.length === 0
    ) {
      lines.push('');
      lines.push('✅ Semua karyawan sudah absen masuk &amp; pulang tepat waktu.');
    } else {
      if (lateItems.length > 0) {
        lines.push('');
        lines.push(`<b>⚠️ Terlambat (${lateItems.length})</b>`);
        const lateEntries = lateItems.map((item, idx) => {
          const masuk = formatTimeId(item.log!.check_in_at, item.inTz, true);
          const mLabel = ` (${formatLateMinutes(item.lateMinutes)})`;
          return `${idx + 1}. <b>${item.nameDisplay}</b>${formatShortOfficeTag(item.officeName)} — <code>${masuk}</code>${mLabel}`;
        });
        lines.push(...wrapExpandableIfLong(lateEntries));
      }

      if (checkInOnlyItems.length > 0) {
        lines.push('');
        lines.push(`<b>⏳ Belum Pulang (${checkInOnlyItems.length})</b>`);
        const inOnlyEntries = checkInOnlyItems.map((item, idx) => {
          const inStr = formatTimeId(item.log!.check_in_at, item.inTz, true);
          return `${idx + 1}. <b>${item.nameDisplay}</b>${formatShortOfficeTag(item.officeName)} — Masuk <code>${inStr}</code>`;
        });
        lines.push(...wrapExpandableIfLong(inOnlyEntries));
      }

      if (checkOutOnlyItems.length > 0) {
        lines.push('');
        lines.push(
          `<b>⚠️ Pulang Tanpa Masuk (${checkOutOnlyItems.length})</b>`
        );
        const outOnlyEntries = checkOutOnlyItems.map((item, idx) => {
          const outStr = formatTimeId(item.log!.check_out_at, item.outTz, true);
          return `${idx + 1}. <b>${item.nameDisplay}</b>${formatShortOfficeTag(item.officeName)} — Pulang <code>${outStr}</code>`;
        });
        lines.push(...wrapExpandableIfLong(outOnlyEntries));
      }

      if (absentItems.length > 0) {
        lines.push('');
        lines.push(`<b>❌ Belum Absen (${absentItems.length})</b>`);
        const absentEntries = absentItems.map(
          (item, idx) =>
            `${idx + 1}. <b>${item.nameDisplay}</b>${formatShortOfficeTag(item.officeName)}`
        );
        lines.push(...wrapExpandableIfLong(absentEntries));
      }
    }
  } else if (filter === 'late') {
    lines.push(`<b>DAFTAR TERLAMBAT${officeTitleSuffix}</b>`);
    lines.push(fullDateLabel);
    lines.push(TELEGRAM_DIVIDER);
    lines.push(
      `⚠️ Terlambat (status tercatat): <b>${lateItems.length}</b> orang\n`
    );
    if (lateItems.length === 0) {
      lines.push('Tidak ada karyawan yang terlambat pada tanggal ini.');
    } else {
      const lateEntries = lateItems.map((item, idx) => {
        const masuk = formatTimeId(item.log!.check_in_at, item.inTz, true);
        const mLabel = ` (${formatLateMinutes(item.lateMinutes)})`;
        return `${idx + 1}. <b>${item.nameDisplay}</b>${formatShortOfficeTag(item.officeName)} — Masuk <code>${masuk}</code>${mLabel}`;
      });
      lines.push(...wrapExpandableIfLong(lateEntries));
    }
  } else if (filter === 'check_in_only') {
    const pendingOut = items.filter((i) => i.status === 'check_in_only');
    lines.push(`<b>BELUM ABSEN PULANG${officeTitleSuffix}</b>`);
    lines.push(fullDateLabel);
    lines.push(TELEGRAM_DIVIDER);
    lines.push(`⏳ Total: <b>${pendingOut.length}</b> orang\n`);
    if (pendingOut.length === 0) {
      lines.push('Semua anggota yang masuk sudah absen pulang.');
    } else {
      const outEntries = pendingOut.map((item, idx) => {
        const masuk = formatTimeId(item.log!.check_in_at, item.inTz, true);
        return `${idx + 1}. <b>${item.nameDisplay}</b>${formatShortOfficeTag(item.officeName)} — Masuk <code>${masuk}</code>`;
      });
      lines.push(...wrapExpandableIfLong(outEntries));
    }
  } else if (filter === 'absent') {
    const absentItems = items.filter((i) => i.status === 'absent');
    lines.push(`<b>BELUM ABSEN${officeTitleSuffix}</b>`);
    lines.push(fullDateLabel);
    lines.push(TELEGRAM_DIVIDER);
    lines.push(`❌ Total: <b>${absentItems.length}</b> orang\n`);
    if (absentItems.length === 0) {
      lines.push('Seluruh anggota aktif sudah tercatat absensinya.');
    } else {
      const absentEntries = absentItems.map(
        (item, idx) =>
          `${idx + 1}. <b>${item.nameDisplay}</b>${formatShortOfficeTag(item.officeName)}`
      );
      lines.push(...wrapExpandableIfLong(absentEntries));
    }
  } else if (options?.returnFilter === 'morning') {
    const checkedInItems = items.filter(
      (i) => i.log !== null && !isCheckOutOnlyLog(i.log)
    );
    const onTimeCount = checkedInItems.filter((i) => !i.isLate).length;
    const absentItems = items.filter((i) => i.status === 'absent');
    const latenessDetail =
      checkedInItems.length === 0
        ? ''
        : lateItems.length === 0
          ? ' (semua tepat waktu)'
          : ` (${onTimeCount} tepat waktu, ${lateItems.length} terlambat)`;

    lines.push(`<b>${morningHeader} (Semua)</b>`);
    lines.push(fullDateLabel);
    lines.push(TELEGRAM_DIVIDER);
    lines.push(
      `Masuk: <b>${checkedInItems.length}/${stats.totalActiveEmployees}</b>${latenessDetail}`
    );
    lines.push(`Belum Absen: <b>${absentItems.length}</b>`);
    appendPerOfficeSummary('morning');

    if (showOfficeBreakdown) {
      const groups = [
        ...policy.officeLocations.map((o) => ({
          id: o.id,
          name: o.name,
          list: items.filter((i) => i.officeId === o.id),
        })),
        {
          id: 'unassigned',
          name: 'Belum Ada Riwayat Lokasi',
          list: items.filter((i) => !i.officeId),
        },
      ].filter((g) => g.list.length > 0);

      for (const group of groups) {
        const gIn = group.list.filter(
          (i) => i.log !== null && !isCheckOutOnlyLog(i.log)
        );
        lines.push('');
        lines.push(
          `<b>📍 ${escapeTelegramHtml(group.name)} (${gIn.length}/${group.list.length} masuk)</b>`
        );
        const entries = group.list.map((item, idx) => {
          if (item.log && !isCheckOutOnlyLog(item.log)) {
            const inStr = formatTimeId(item.log.check_in_at, item.inTz, true);
            const tag = item.isLate
              ? ` [Terlambat: ${formatLateMinutes(item.lateMinutes)}]`
              : item.isManualAdmin
                ? ' [Admin]'
                : '';
            return `${idx + 1}. ✅ <b>${item.nameDisplay}</b>${tag} — <code>${inStr}</code>`;
          }
          return `${idx + 1}. ❌ <b>${item.nameDisplay}</b> — Belum absen`;
        });
        lines.push(...wrapExpandableIfLong(entries));
      }
    } else {
      if (checkedInItems.length > 0) {
        lines.push('');
        lines.push(`<b>✅ Sudah Masuk (${checkedInItems.length})</b>`);
        const inEntries = checkedInItems.map((item, idx) => {
          const inStr = formatTimeId(item.log!.check_in_at, item.inTz, true);
          const tag = item.isLate
            ? ` [Terlambat: ${formatLateMinutes(item.lateMinutes)}]`
            : item.isManualAdmin
              ? ' [Admin]'
              : '';
          return `${idx + 1}. <b>${item.nameDisplay}</b>${tag} — <code>${inStr}</code>`;
        });
        lines.push(...wrapExpandableIfLong(inEntries));
      }

      if (absentItems.length > 0) {
        lines.push('');
        lines.push(`<b>❌ Belum Absen (${absentItems.length})</b>`);
        const absentEntries = absentItems.map(
          (item, idx) => `${idx + 1}. <b>${item.nameDisplay}</b>`
        );
        lines.push(...wrapExpandableIfLong(absentEntries));
      }
    }
  } else {
    const completeItems = items.filter((i) => i.status === 'complete');
    const checkInOnlyItems = items.filter((i) => i.status === 'check_in_only');
    const checkOutOnlyItems = items.filter(
      (i) => i.status === 'check_out_only'
    );
    const absentItems = items.filter((i) => i.status === 'absent');

    lines.push(`<b>${eveningHeader} (Semua)</b>`);
    lines.push(fullDateLabel);
    lines.push(TELEGRAM_DIVIDER);
    lines.push(
      `Sudah Pulang: <b>${stats.completeCount}/${stats.totalActiveEmployees}</b>`
    );
    lines.push(
      `Belum Pulang: <b>${stats.checkInOnlyCount}</b> · Belum Absen: <b>${stats.absentCount}</b>`
    );
    if (lateItems.length > 0) {
      lines.push(`Terlambat: <b>${lateItems.length}</b>`);
    }
    appendPerOfficeSummary('evening');

    if (showOfficeBreakdown) {
      const groups = [
        ...policy.officeLocations.map((o) => ({
          id: o.id,
          name: o.name,
          list: items.filter((i) => i.officeId === o.id),
        })),
        {
          id: 'unassigned',
          name: 'Belum Ada Riwayat Lokasi',
          list: items.filter((i) => !i.officeId),
        },
      ].filter((g) => g.list.length > 0);

      for (const group of groups) {
        const gComplete = group.list.filter(
          (i) => i.status === 'complete'
        ).length;
        lines.push('');
        lines.push(
          `<b>📍 ${escapeTelegramHtml(group.name)} (${gComplete}/${group.list.length} pulang)</b>`
        );
        const entries = group.list.map((item, idx) => {
          if (item.status === 'complete' && item.log) {
            const inStr = formatTimeId(item.log.check_in_at, item.inTz, true);
            const outStr = formatTimeId(
              item.log.check_out_at,
              item.outTz,
              true
            );
            const mins = calculateWorkDurationMinutes(
              item.log.check_in_at,
              item.log.check_out_at
            );
            const durText =
              mins !== null ? ` (${formatWorkDurationId(mins)})` : '';
            const tag = item.isLate
              ? ` [Terlambat: ${formatLateMinutes(item.lateMinutes)}]`
              : item.isManualAdmin
                ? ' [Admin]'
                : '';
            return `${idx + 1}. ✅ <b>${item.nameDisplay}</b>${tag}\n   <code>${inStr} → ${outStr}</code>${durText}`;
          }
          if (item.status === 'check_in_only' && item.log) {
            const inStr = formatTimeId(item.log.check_in_at, item.inTz, true);
            const tag = item.isLate
              ? ` [Terlambat: ${formatLateMinutes(item.lateMinutes)}]`
              : item.isManualAdmin
                ? ' [Admin]'
                : '';
            return `${idx + 1}. ⏳ <b>${item.nameDisplay}</b>${tag} — Masuk <code>${inStr}</code>`;
          }
          if (item.status === 'check_out_only' && item.log) {
            const outStr = formatTimeId(
              item.log.check_out_at,
              item.outTz,
              true
            );
            return `${idx + 1}. ⚠️ <b>${item.nameDisplay}</b> — Pulang <code>${outStr}</code>`;
          }
          return `${idx + 1}. ❌ <b>${item.nameDisplay}</b> — Belum absen`;
        });
        lines.push(...wrapExpandableIfLong(entries));
      }
    } else {
      if (completeItems.length > 0) {
        lines.push('');
        lines.push(`<b>✅ Sudah Pulang (${completeItems.length})</b>`);
        const completeEntries = completeItems.map((item, idx) => {
          const inStr = formatTimeId(item.log!.check_in_at, item.inTz, true);
          const outStr = formatTimeId(item.log!.check_out_at, item.outTz, true);
          const mins = calculateWorkDurationMinutes(
            item.log!.check_in_at,
            item.log!.check_out_at
          );
          const durText =
            mins !== null ? ` (${formatWorkDurationId(mins)})` : '';
          const tag = item.isLate
            ? ` [Terlambat: ${formatLateMinutes(item.lateMinutes)}]`
            : item.isManualAdmin
              ? ' [Admin]'
              : '';
          return `${idx + 1}. <b>${item.nameDisplay}</b>${tag}\n   <code>${inStr} → ${outStr}</code>${durText}`;
        });
        lines.push(...wrapExpandableIfLong(completeEntries));
      }

      if (checkInOnlyItems.length > 0) {
        lines.push('');
        lines.push(`<b>⏳ Belum Pulang (${checkInOnlyItems.length})</b>`);
        const inOnlyEntries = checkInOnlyItems.map((item, idx) => {
          const inStr = formatTimeId(item.log!.check_in_at, item.inTz, true);
          const tag = item.isLate
            ? ` [Terlambat: ${formatLateMinutes(item.lateMinutes)}]`
            : item.isManualAdmin
              ? ' [Admin]'
              : '';
          return `${idx + 1}. <b>${item.nameDisplay}</b>${tag} — Masuk <code>${inStr}</code>`;
        });
        lines.push(...wrapExpandableIfLong(inOnlyEntries));
      }

      if (checkOutOnlyItems.length > 0) {
        lines.push('');
        lines.push(`<b>⚠️ Pulang Tanpa Masuk (${checkOutOnlyItems.length})</b>`);
        const outOnlyEntries = checkOutOnlyItems.map((item, idx) => {
          const outStr = formatTimeId(item.log!.check_out_at, item.outTz, true);
          return `${idx + 1}. <b>${item.nameDisplay}</b> — Pulang <code>${outStr}</code>`;
        });
        lines.push(...wrapExpandableIfLong(outOnlyEntries));
      }

      if (absentItems.length > 0) {
        lines.push('');
        lines.push(`<b>❌ Belum Absen (${absentItems.length})</b>`);
        const absentEntries = absentItems.map(
          (item, idx) => `${idx + 1}. <b>${item.nameDisplay}</b>`
        );
        lines.push(...wrapExpandableIfLong(absentEntries));
      }
    }
  }

  const footer = config.customFooterNote.trim();
  if (footer) {
    lines.push('');
    lines.push(`<i>${escapeTelegramHtml(footer)}</i>`);
  }

  const officeKeyboardOptions: TelegramOfficeKeyboardOptions | undefined =
    hasMultipleOffices
      ? {
          offices: policy.officeLocations.map((o, idx) => ({
            index: idx,
            name: o.name,
          })),
          selectedIndex: requestedOfficeIdx,
        }
      : undefined;

  return {
    date: dateStr,
    text: lines.join('\n'),
    stats,
    replyMarkup: buildTelegramSummaryKeyboard(
      dateStr,
      filter,
      options?.returnFilter,
      officeKeyboardOptions
    ),
  };
}
