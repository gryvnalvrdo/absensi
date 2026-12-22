'use client';

import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Check,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SegmentedTabs } from '@/components/ui/segmented-tabs';
import { SettingToggleRow, Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useRealtimeAttendance } from '@/features/admin/hooks/useRealtimeAttendance';
import type {
  TelegramBotConfig,
  TelegramRecipient,
  TelegramRecipientStatus,
  TelegramScheduleDays,
  TelegramTimezone,
} from '@/lib/telegram/scheduleConfig';
import type { ApiResponse } from '@/types/attendance';

interface TelegramConfigPayload {
  config: TelegramBotConfig;
  botTokenConfigured: boolean;
  webhookSecretConfigured: boolean;
  previewMorningHtml: string;
  previewEveningHtml: string;
}

function unescapeTelegramEntities(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

function renderFormattedLine(line: string, lineIdx: number): ReactNode {
  const tagRegex = /^<(b|i|code)>([\s\S]*)<\/\1>$/;
  const parts = line.split(/(<(?:b|i|code)>[\s\S]*?<\/(?:b|i|code)>)/g);

  return (
    <Fragment key={lineIdx}>
      {parts.map((part, idx) => {
        const match = part.match(tagRegex);
        if (!match) {
          return (
            <Fragment key={idx}>{unescapeTelegramEntities(part)}</Fragment>
          );
        }
        const tag = match[1];
        const inner = unescapeTelegramEntities(match[2] ?? '');
        if (tag === 'b') {
          return (
            <strong key={idx} className="font-semibold text-zinc-950">
              {inner}
            </strong>
          );
        }
        if (tag === 'i') {
          return (
            <em key={idx} className="text-zinc-500 italic">
              {inner}
            </em>
          );
        }
        return (
          <code
            key={idx}
            className="rounded bg-zinc-200/70 px-1 py-0.5 text-[11px] font-medium tabular-nums text-zinc-900"
          >
            {inner}
          </code>
        );
      })}
      {'\n'}
    </Fragment>
  );
}

function TelegramPreview({ html }: { html: string }) {
  const segments = html.split(/(<blockquote expandable>[\s\S]*?<\/blockquote>)/g);

  return (
    <div className="max-h-[430px] overflow-y-auto rounded-xl border border-zinc-200/80 bg-[#F9FAFB] p-4 font-sans text-xs leading-relaxed whitespace-pre-wrap text-zinc-800">
      {segments.map((seg, segIdx) => {
        const quoteMatch = seg.match(
          /^<blockquote expandable>([\s\S]*)<\/blockquote>$/
        );
        if (quoteMatch) {
          const innerLines = (quoteMatch[1] ?? '').split('\n');
          return (
            <div
              key={segIdx}
              className="my-1.5 rounded-lg border-l-2 border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-700"
            >
              {innerLines.map((line, lineIdx) =>
                renderFormattedLine(line, lineIdx)
              )}
            </div>
          );
        }
        return (
          <Fragment key={segIdx}>
            {seg.split('\n').map((line, lineIdx) =>
              renderFormattedLine(line, lineIdx)
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

function RecipientStatusBadge({ status }: { status: TelegramRecipientStatus }) {
  switch (status) {
    case 'approved':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Aktif
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Menunggu
        </span>
      );
    case 'blocked':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-600">
          <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
          Nonaktif
        </span>
      );
  }
}

export function TelegramManagerClient() {
  const [payload, setPayload] = useState<TelegramConfigPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  // Editable form state synced from server config
  const [timezone, setTimezone] = useState<TelegramTimezone>('Asia/Makassar');
  const [activeDays, setActiveDays] = useState<TelegramScheduleDays>('all');
  const [morningEnabled, setMorningEnabled] = useState(true);
  const [morningTime, setMorningTime] = useState('10:00');
  const [eveningEnabled, setEveningEnabled] = useState(true);
  const [eveningTime, setEveningTime] = useState('18:00');
  const [skipIfNoAttendance, setSkipIfNoAttendance] = useState(true);
  const [morningTitle, setMorningTitle] = useState('REKAP ABSEN MASUK PAGI');
  const [eveningTitle, setEveningTitle] = useState('REKAP ABSENSI HARIAN');
  const [footerNote, setFooterNote] = useState('');

  const [savingConfig, setSavingConfig] = useState(false);
  const [sendingType, setSendingType] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<'morning' | 'all'>('morning');

  // Add ID dialog
  const [addOpen, setAddOpen] = useState(false);
  const [newChatId, setNewChatId] = useState('');
  const [newChatName, setNewChatName] = useState('');
  const [addingRecipient, setAddingRecipient] = useState(false);

  const syncFormState = useCallback((cfg: TelegramBotConfig) => {
    setTimezone(cfg.timezone);
    setActiveDays(cfg.activeDays);
    setMorningEnabled(cfg.morningEnabled);
    setMorningTime(cfg.morningTime);
    setEveningEnabled(cfg.eveningEnabled);
    setEveningTime(cfg.eveningTime);
    setSkipIfNoAttendance(cfg.skipIfNoAttendance ?? true);
    setMorningTitle(cfg.morningTitle);
    setEveningTitle(cfg.eveningTitle);
    setFooterNote(cfg.customFooterNote);
  }, []);

  const fetchConfig = useCallback(
    async (options?: { silent?: boolean; syncForm?: boolean }) => {
      const silent = options?.silent ?? false;
      const syncForm = options?.syncForm ?? false;
      if (!silent) {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await fetch('/api/admin/telegram/config', {
          cache: 'no-store',
        });
        const json = (await res.json()) as ApiResponse<TelegramConfigPayload>;
        if (!res.ok || !json.success || !json.data) {
          if (!silent) {
            setError(json.error ?? 'Gagal memuat pengaturan bot Telegram.');
          }
          return;
        }
        setPayload(json.data);
        if (syncForm || !silent) {
          syncFormState(json.data.config);
        }
      } catch {
        if (!silent) {
          setError('Gagal terhubung ke server.');
        }
      } finally {
        setLoading(false);
      }
    },
    [syncFormState]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchConfig({ syncForm: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchConfig]);

  const handleRealtimeChange = useCallback(() => {
    void fetchConfig({ silent: true, syncForm: false });
  }, [fetchConfig]);

  const { connectionState } = useRealtimeAttendance({
    activeDate: '',
    enabled: true,
    onChangeDetected: handleRealtimeChange,
  });

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setNotice(null);

    try {
      const res = await fetch('/api/admin/telegram/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          timezone,
          activeDays,
          morningEnabled,
          morningTime,
          eveningEnabled,
          eveningTime,
          skipIfNoAttendance,
          morningTitle,
          eveningTitle,
          customFooterNote: footerNote,
        }),
      });
      const json = (await res.json()) as ApiResponse<TelegramConfigPayload>;
      if (!res.ok || !json.success || !json.data) {
        setNotice({
          kind: 'error',
          text: json.error ?? 'Gagal menyimpan pengaturan.',
        });
        return;
      }
      setPayload(json.data);
      syncFormState(json.data.config);
      setNotice({ kind: 'success', text: 'Pengaturan jadwal & pesan disimpan.' });
    } catch {
      setNotice({ kind: 'error', text: 'Gagal menghubungi server.' });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSendNow = async (
    type: 'morning' | 'evening' | 'all',
    chatId?: string
  ) => {
    const key = chatId ? `${type}:${chatId}` : type;
    setSendingType(key);
    setNotice(null);

    try {
      const res = await fetch('/api/admin/telegram/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(chatId ? { type, chatId } : { type }),
      });
      const json = (await res.json()) as ApiResponse<{
        date: string;
        sentCount: number;
      }>;
      if (!res.ok || !json.success || !json.data) {
        setNotice({
          kind: 'error',
          text: json.error ?? 'Gagal mengirim pesan Telegram.',
        });
        return;
      }
      setNotice({
        kind: 'success',
        text: `Terkirim ke ${json.data.sentCount} penerima Telegram.`,
      });
    } catch {
      setNotice({ kind: 'error', text: 'Gagal menghubungi server.' });
    } finally {
      setSendingType(null);
    }
  };

  const handleUpdateRecipientStatus = async (
    recipient: TelegramRecipient,
    nextStatus: TelegramRecipientStatus
  ) => {
    setNotice(null);
    try {
      const res = await fetch('/api/admin/telegram/recipients', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: recipient.chatId,
          status: nextStatus,
        }),
      });
      const json = (await res.json()) as ApiResponse<{
        config: TelegramBotConfig;
      }>;
      if (!res.ok || !json.success || !json.data) {
        setNotice({
          kind: 'error',
          text: json.error ?? 'Gagal mengubah status penerima.',
        });
        return;
      }
      setPayload((prev) =>
        prev ? { ...prev, config: json.data!.config } : prev
      );
      setNotice({
        kind: 'success',
        text:
          nextStatus === 'approved'
            ? `${recipient.name} disetujui.`
            : `${recipient.name} dinonaktifkan.`,
      });
    } catch {
      setNotice({ kind: 'error', text: 'Gagal menghubungi server.' });
    }
  };

  const handleDeleteRecipient = async (recipient: TelegramRecipient) => {
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/telegram/recipients?chatId=${encodeURIComponent(recipient.chatId)}`,
        { method: 'DELETE' }
      );
      const json = (await res.json()) as ApiResponse<{
        config: TelegramBotConfig;
      }>;
      if (!res.ok || !json.success || !json.data) {
        setNotice({
          kind: 'error',
          text: json.error ?? 'Gagal menghapus penerima.',
        });
        return;
      }
      setPayload((prev) =>
        prev ? { ...prev, config: json.data!.config } : prev
      );
    } catch {
      setNotice({ kind: 'error', text: 'Gagal menghubungi server.' });
    }
  };

  const handleAddRecipient = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingRecipient(true);
    setNotice(null);

    try {
      const res = await fetch('/api/admin/telegram/recipients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: newChatId.trim(),
          name: newChatName.trim(),
        }),
      });
      const json = (await res.json()) as ApiResponse<{
        config: TelegramBotConfig;
      }>;
      if (!res.ok || !json.success || !json.data) {
        setNotice({
          kind: 'error',
          text: json.error ?? 'Gagal menambahkan penerima.',
        });
        return;
      }
      setPayload((prev) =>
        prev ? { ...prev, config: json.data!.config } : prev
      );
      setAddOpen(false);
      setNewChatId('');
      setNewChatName('');
      setNotice({ kind: 'success', text: 'Penerima Telegram ditambahkan.' });
    } catch {
      setNotice({ kind: 'error', text: 'Gagal menghubungi server.' });
    } finally {
      setAddingRecipient(false);
    }
  };

  const recipients = [...(payload?.config.recipients ?? [])].sort((a, b) => {
    const rank: Record<TelegramRecipientStatus, number> = {
      pending: 0,
      approved: 1,
      blocked: 2,
    };
    return rank[a.status] - rank[b.status];
  });
  const pendingCount = recipients.filter((r) => r.status === 'pending').length;

  const timezoneLabel =
    timezone === 'Asia/Jakarta'
      ? 'WIB (Jakarta)'
      : timezone === 'Asia/Jayapura'
        ? 'WIT (Jayapura)'
        : 'WITA (Makassar)';
  const activeDaysLabel =
    activeDays === 'mon_sat'
      ? 'Senin – Sabtu'
      : activeDays === 'mon_fri'
        ? 'Senin – Jumat'
        : 'Setiap Hari';

  const renderRecipientActions = (rec: TelegramRecipient) => (
    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
      {rec.status === 'pending' && (
        <Button
          type="button"
          size="sm"
          onClick={() => void handleUpdateRecipientStatus(rec, 'approved')}
          className="h-8 bg-[#18181B] px-2.5 text-xs text-white hover:bg-zinc-800"
        >
          <Check className="mr-1 h-3 w-3" />
          Setujui
        </Button>
      )}
      {rec.status === 'approved' && (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={sendingType !== null}
            onClick={() => void handleSendNow('all', rec.chatId)}
            className="h-8 border-zinc-200 bg-white px-2.5 text-xs text-zinc-700 hover:bg-zinc-50"
          >
            Tes
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleUpdateRecipientStatus(rec, 'blocked')}
            className="h-8 border-zinc-200 bg-white px-2.5 text-xs text-zinc-600 hover:bg-zinc-50"
          >
            Nonaktifkan
          </Button>
        </>
      )}
      {rec.status === 'blocked' && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleUpdateRecipientStatus(rec, 'approved')}
          className="h-8 border-zinc-200 bg-white px-2.5 text-xs text-zinc-800 hover:bg-zinc-50"
        >
          Aktifkan
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void handleDeleteRecipient(rec)}
        aria-label={`Hapus ${rec.name}`}
        className="h-8 border-zinc-200 bg-white px-2 text-red-600 hover:bg-red-50 hover:text-red-700"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl">
            Bot Telegram
          </h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              connectionState === 'live'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-zinc-200 bg-white text-zinc-500'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connectionState === 'live'
                  ? 'animate-pulse bg-emerald-500'
                  : 'bg-zinc-400'
              }`}
            />
            Live
          </span>
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <Button
            type="button"
            variant="outline"
            disabled={sendingType !== null || loading}
            onClick={() => void handleSendNow('morning')}
            className="h-9 border-zinc-200 bg-white px-3.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
          >
            {sendingType === 'morning' ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="mr-1.5 h-3.5 w-3.5" />
            )}
            Kirim Pagi
          </Button>
          <Button
            type="button"
            disabled={sendingType !== null || loading}
            onClick={() => void handleSendNow('evening')}
            className="h-9 rounded-lg bg-[#18181B] px-3.5 text-xs font-semibold text-white hover:bg-zinc-800"
          >
            {sendingType === 'evening' ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="mr-1.5 h-3.5 w-3.5" />
            )}
            Kirim Ringkas
          </Button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
            notice.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="font-semibold hover:underline"
          >
            Tutup
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
          {error}
        </div>
      )}

      {loading && !payload ? (
        <div className="rounded-xl border border-zinc-200/90 bg-white p-12">
          <LoadingSpinner label="Memuat data..." />
        </div>
      ) : payload ? (
        <>
          {/* Penerima & Chat ID Masuk */}
          <div className="overflow-hidden rounded-xl border border-zinc-200/90 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-950">
                  Penerima &amp; Chat Masuk ({recipients.length})
                </h2>
                {pendingCount > 0 && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    {pendingCount} Menunggu
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() =>
                    void fetchConfig({ silent: true, syncForm: false })
                  }
                  aria-label="Muat ulang"
                  className="h-8 w-8 border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setAddOpen(true)}
                  className="h-8 bg-[#18181B] px-3 text-xs font-semibold text-white hover:bg-zinc-800"
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Tambah ID
                </Button>
              </div>
            </div>

            {/* Mobile Cards */}
            <div className="divide-y divide-zinc-100 md:hidden">
              {recipients.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-zinc-400">
                  Belum ada Chat ID masuk. Minta rekan chat ke bot Telegram absensi GMM.
                </div>
              ) : (
                recipients.map((rec) => (
                  <div
                    key={rec.chatId}
                    className={`space-y-3 p-4 ${
                      rec.status === 'pending' ? 'bg-amber-50/30' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-zinc-950">
                          {rec.name}
                        </p>
                        <p className="truncate text-xs text-zinc-500">
                          {rec.username ? `@${rec.username}` : rec.chatType}
                          {rec.lastMessage ? ` • "${rec.lastMessage}"` : ''}
                        </p>
                        <p className="mt-1 text-xs tabular-nums text-zinc-600">
                          ID: {rec.chatId}
                        </p>
                      </div>
                      <div className="shrink-0">
                        <RecipientStatusBadge status={rec.status} />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      {renderRecipientActions(rec)}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-zinc-200/80 bg-white hover:bg-white">
                    <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                      Akun / Grup
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                      Chat ID
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                      Status
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                      Aksi
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recipients.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        className="py-8 text-center text-sm text-zinc-400"
                      >
                        Belum ada Chat ID masuk. Minta rekan chat ke bot Telegram absensi GMM.
                      </TableCell>
                    </TableRow>
                  ) : (
                    recipients.map((rec) => (
                      <TableRow
                        key={rec.chatId}
                        className={`border-b border-zinc-100 hover:bg-zinc-50/70 ${
                          rec.status === 'pending' ? 'bg-amber-50/30' : ''
                        }`}
                      >
                        <TableCell>
                          <div>
                            <p className="font-semibold text-zinc-950">
                              {rec.name}
                            </p>
                            <p className="text-xs text-zinc-500">
                              {rec.username ? `@${rec.username}` : rec.chatType}
                              {rec.lastMessage ? ` • "${rec.lastMessage}"` : ''}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs tabular-nums text-zinc-700">
                          {rec.chatId}
                        </TableCell>
                        <TableCell>
                          <RecipientStatusBadge status={rec.status} />
                        </TableCell>
                        <TableCell className="text-right">
                          {renderRecipientActions(rec)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Jadwal & Format Pesan + Pratinjau */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="space-y-4 rounded-xl border border-zinc-200/90 bg-white p-4 sm:p-5 lg:col-span-6"
            >
              <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-950">
                  <Clock className="h-4 w-4 text-zinc-500" />
                  Jadwal &amp; Format Pesan
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-zinc-600">
                    Zona Waktu
                  </Label>
                  <Select
                    value={timezone}
                    onValueChange={(v) => {
                      if (v) setTimezone(v as TelegramTimezone);
                    }}
                  >
                    <SelectTrigger className="h-9 w-full border-zinc-200 bg-white text-xs">
                      <SelectValue>{timezoneLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Asia/Jakarta">WIB (Jakarta)</SelectItem>
                      <SelectItem value="Asia/Makassar">
                        WITA (Makassar)
                      </SelectItem>
                      <SelectItem value="Asia/Jayapura">WIT (Jayapura)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-zinc-600">
                    Hari Aktif
                  </Label>
                  <Select
                    value={activeDays}
                    onValueChange={(v) => {
                      if (v) setActiveDays(v as TelegramScheduleDays);
                    }}
                  >
                    <SelectTrigger className="h-9 w-full border-zinc-200 bg-white text-xs">
                      <SelectValue>{activeDaysLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Setiap Hari</SelectItem>
                      <SelectItem value="mon_sat">Senin – Sabtu</SelectItem>
                      <SelectItem value="mon_fri">Senin – Jumat</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-zinc-200/80 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Label
                      htmlFor="morning-time"
                      className="text-xs font-semibold text-zinc-900"
                    >
                      Rekap Pagi
                    </Label>
                    <label className="inline-flex cursor-pointer items-center gap-2 select-none">
                      <span
                        className={`text-[11px] font-medium ${
                          morningEnabled ? 'text-zinc-900' : 'text-zinc-400'
                        }`}
                      >
                        {morningEnabled ? 'Aktif' : 'Nonaktif'}
                      </span>
                      <Switch
                        size="sm"
                        checked={morningEnabled}
                        onCheckedChange={setMorningEnabled}
                      />
                    </label>
                  </div>
                  <Input
                    id="morning-time"
                    type="time"
                    value={morningTime}
                    disabled={!morningEnabled}
                    onChange={(e) => setMorningTime(e.target.value)}
                    className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
                  />
                </div>

                <div className="space-y-2 rounded-xl border border-zinc-200/80 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Label
                      htmlFor="evening-time"
                      className="text-xs font-semibold text-zinc-900"
                    >
                      Rekap Harian
                    </Label>
                    <label className="inline-flex cursor-pointer items-center gap-2 select-none">
                      <span
                        className={`text-[11px] font-medium ${
                          eveningEnabled ? 'text-zinc-900' : 'text-zinc-400'
                        }`}
                      >
                        {eveningEnabled ? 'Aktif' : 'Nonaktif'}
                      </span>
                      <Switch
                        size="sm"
                        checked={eveningEnabled}
                        onCheckedChange={setEveningEnabled}
                      />
                    </label>
                  </div>
                  <Input
                    id="evening-time"
                    type="time"
                    value={eveningTime}
                    disabled={!eveningEnabled}
                    onChange={(e) => setEveningTime(e.target.value)}
                    className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
                  />
                </div>
              </div>

              <SettingToggleRow
                label="Lewati kirim otomatis jika belum ada yang absen"
                description="Jika 0 karyawan absen pada hari itu (misal libur mendadak), rekap otomatis tidak dikirim ke Telegram. Perintah /rekap & kirim manual tetap berfungsi."
                checked={skipIfNoAttendance}
                onCheckedChange={setSkipIfNoAttendance}
                checkedLabel="Aktif"
                uncheckedLabel="Nonaktif"
              />

              <p className="rounded-lg bg-zinc-50 px-3 py-2 text-[11px] leading-relaxed text-zinc-600">
                Catatan: Rekap otomatis &amp; Web Push juga otomatis berhenti saat
                Tanggal Merah (diatur di Pengaturan → Umum &amp; Jadwal) dan di
                luar Hari Aktif, sementara karyawan tetap dapat absen di
                aplikasi.
              </p>

              <div className="space-y-1.5">
                <Label
                  htmlFor="morning-title"
                  className="text-xs font-medium text-zinc-600"
                >
                  Judul Rekap Pagi
                </Label>
                <Input
                  id="morning-title"
                  value={morningTitle}
                  onChange={(e) => setMorningTitle(e.target.value)}
                  className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="evening-title"
                  className="text-xs font-medium text-zinc-600"
                >
                  Judul Rekap Harian
                </Label>
                <Input
                  id="evening-title"
                  value={eveningTitle}
                  onChange={(e) => setEveningTitle(e.target.value)}
                  className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="footer-note"
                  className="text-xs font-medium text-zinc-600"
                >
                  Catatan Tambahan (Opsional)
                </Label>
                <Input
                  id="footer-note"
                  value={footerNote}
                  onChange={(e) => setFooterNote(e.target.value)}
                  placeholder="Contoh: Mohon pastikan absen pulang pukul 17:00"
                  className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
                />
              </div>

              <Button
                type="submit"
                disabled={savingConfig}
                className="h-9 w-full bg-[#18181B] text-xs font-semibold text-white hover:bg-zinc-800"
              >
                {savingConfig ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <Save className="mr-1.5 h-3.5 w-3.5" />
                    Simpan Pengaturan
                  </>
                )}
              </Button>
            </form>

            <div className="space-y-3 rounded-xl border border-zinc-200/90 bg-white p-4 sm:p-5 lg:col-span-6">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                <h2 className="text-sm font-semibold text-zinc-950">
                  Pratinjau Pesan
                </h2>
                <SegmentedTabs<'morning' | 'all'>
                  ariaLabel="Jenis pratinjau pesan"
                  fullWidth={false}
                  size="sm"
                  value={previewTab}
                  onChange={setPreviewTab}
                  items={[
                    { value: 'morning', label: 'Pagi' },
                    { value: 'all', label: 'Harian' },
                  ]}
                />
              </div>

              <TelegramPreview
                html={
                  previewTab === 'morning'
                    ? payload.previewMorningHtml
                    : payload.previewEveningHtml
                }
              />
            </div>
          </div>
        </>
      ) : null}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-zinc-950">
              Tambah Penerima Telegram
            </DialogTitle>
            <DialogDescription className="text-zinc-500">
              Masukkan Chat ID atau tunggu mereka chat bot untuk muncul otomatis.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleAddRecipient(e)} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="add-chat-id">Chat ID</Label>
              <Input
                id="add-chat-id"
                value={newChatId}
                onChange={(e) => setNewChatId(e.target.value)}
                placeholder="6262437932"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-chat-name">Nama Penerima / Grup</Label>
              <Input
                id="add-chat-name"
                value={newChatName}
                onChange={(e) => setNewChatName(e.target.value)}
                placeholder="HRD Pusat"
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={addingRecipient}
                className="bg-[#18181B] text-white hover:bg-zinc-800"
              >
                {addingRecipient ? 'Menyimpan...' : 'Simpan'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
