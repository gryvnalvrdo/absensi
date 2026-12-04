import { getDailyCompletionStatus, isCheckOutOnlyLog } from '@/lib/attendance/dailyState';
import { STORAGE_BUCKET_NAME } from '@/lib/constants';
import {
  formatShortDateId,
  formatTimeId,
  getLocalDateTimeParts,
} from '@/lib/date/timeHelper';
import {
  inferIndonesianTimezoneFromCoords,
  normalizeIndonesianTimezone,
} from '@/lib/date/timezoneHelper';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { fetchAppSettings } from '@/lib/supabase/settingsHelper';
import {
  escapeTelegramHtml,
  isValidSecretToken,
} from '@/lib/telegram/security';
import type {
  AdminDailyStats,
  AttendanceLog,
  EmployeePublic,
} from '@/types/attendance';

export { escapeTelegramHtml, isValidSecretToken };

export function getAllowedTelegramChatIds(): string[] {
  const raw = process.env.TELEGRAM_HR_CHAT_ID ?? '';
  return raw
    .split(/[\s,]+/)
    .map((id) => id.trim())
    .filter((id) => /^-?\d+$/.test(id));
}

export function isTelegramConfigured(): {
  configured: boolean;
  missing: string[];
} {
  const missing: string[] = [];
  if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) {
    missing.push('TELEGRAM_BOT_TOKEN');
  }
  if (getAllowedTelegramChatIds().length === 0) {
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
          text: htmlText.slice(0, 4000),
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

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Telegram API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function buildDailyTelegramSummary(
  targetDateStr?: string,
  filter: 'all' | 'check_in_only' | 'absent' = 'all'
): Promise<{ date: string; text: string; stats: AdminDailyStats }> {
  const settings = await fetchAppSettings();
  const fallbackTimezone =
    normalizeIndonesianTimezone(settings.timezone) ?? 'Asia/Makassar';
  const dateStr =
    targetDateStr && /^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)
      ? targetDateStr
      : getLocalDateTimeParts(new Date(), fallbackTimezone).dateStr;

  const adminClient = createAdminSupabaseClient();
  const [empRes, logRes] = await Promise.all([
    adminClient
      .from('employees')
      .select('id, full_name, position, is_active')
      .order('full_name', { ascending: true }),
    adminClient
      .from('attendance_logs')
      .select('*')
      .eq('attendance_date', dateStr),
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
    return { employee, log, status, inTz, outTz };
  });

  const stats: AdminDailyStats = {
    totalActiveEmployees: activeEmployees.length,
    completeCount: items.filter((i) => i.status === 'complete').length,
    checkInOnlyCount: items.filter((i) => i.status === 'check_in_only').length,
    checkOutOnlyCount: items.filter((i) => i.status === 'check_out_only').length,
    absentCount: items.filter((i) => i.status === 'absent').length,
  };

  const titleDate = escapeTelegramHtml(formatShortDateId(dateStr));
  const lines: string[] = [];

  if (filter === 'check_in_only') {
    const pendingOut = items.filter((i) => i.status === 'check_in_only');
    lines.push(`<b>Belum Absen Pulang — ${titleDate}</b>`);
    lines.push(`Jumlah: <b>${pendingOut.length}</b> orang\n`);
    if (pendingOut.length === 0) {
      lines.push('Semua anggota yang masuk sudah melakukan absen pulang.');
    } else {
      pendingOut.forEach((item, idx) => {
        const masuk = formatTimeId(item.log!.check_in_at, item.inTz, true);
        lines.push(
          `${idx + 1}. <b>${escapeTelegramHtml(item.employee.full_name)}</b> (${escapeTelegramHtml(item.employee.position)}) — Masuk ${masuk}`
        );
      });
    }
  } else if (filter === 'absent') {
    const absentItems = items.filter((i) => i.status === 'absent');
    lines.push(`<b>Belum Absen Hari Ini — ${titleDate}</b>`);
    lines.push(`Jumlah: <b>${absentItems.length}</b> orang\n`);
    if (absentItems.length === 0) {
      lines.push('Seluruh anggota aktif sudah tercatat absensinya hari ini.');
    } else {
      absentItems.forEach((item, idx) => {
        lines.push(
          `${idx + 1}. <b>${escapeTelegramHtml(item.employee.full_name)}</b> (${escapeTelegramHtml(item.employee.position)})`
        );
      });
    }
  } else {
    lines.push(`<b>Rekap Absensi Harian — ${titleDate}</b>`);
    lines.push(
      `Total Aktif: <b>${stats.totalActiveEmployees}</b> | Lengkap: <b>${stats.completeCount}</b> | Masuk Saja: <b>${stats.checkInOnlyCount}</b> | Pulang Saja: <b>${stats.checkOutOnlyCount}</b> | Belum Absen: <b>${stats.absentCount}</b>\n`
    );

    const maxListed = 40;
    items.slice(0, maxListed).forEach((item, idx) => {
      const name = escapeTelegramHtml(item.employee.full_name);
      const pos = escapeTelegramHtml(item.employee.position);
      if (item.status === 'absent') {
        lines.push(`${idx + 1}. [Belum] <b>${name}</b> (${pos})`);
        return;
      }
      const isOutOnly = item.log ? isCheckOutOnlyLog(item.log) : false;
      const inStr = isOutOnly
        ? '-'
        : formatTimeId(item.log!.check_in_at, item.inTz, true);
      const outStr = item.log?.check_out_at
        ? formatTimeId(item.log.check_out_at, item.outTz, true)
        : '-';
      const tag =
        item.status === 'complete'
          ? '[Lengkap]'
          : item.status === 'check_in_only'
            ? '[Masuk Saja]'
            : '[Pulang Saja]';
      lines.push(
        `${idx + 1}. ${tag} <b>${name}</b> (${pos}) — Masuk: ${inStr} | Pulang: ${outStr}`
      );
    });

    if (items.length > maxListed) {
      lines.push(
        `\n...dan ${items.length - maxListed} anggota lainnya. Lihat rekap lengkap di Panel Admin.`
      );
    }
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
