'use client';

import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SegmentedTabs } from '@/components/ui/segmented-tabs';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { TelegramRecipientsPanel } from '@/features/admin/components/TelegramRecipientsPanel';
import { TelegramSettingsForm } from '@/features/admin/components/TelegramSettingsForm';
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

export function TelegramManagerClient() {
  const toast = useToast();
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
  const [confirmSend, setConfirmSend] = useState<{
    type: 'morning' | 'evening' | 'all';
    chatId?: string;
    recipientName?: string;
  } | null>(null);
  const [previewTab, setPreviewTab] = useState<'morning' | 'all'>('morning');
  const [mobileSection, setMobileSection] = useState<'settings' | 'preview'>(
    'settings'
  );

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
      toast.success('Pengaturan jadwal & pesan Telegram disimpan.');
    } catch {
      toast.error('Gagal menghubungi server.');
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
        const msg = json.error ?? 'Gagal mengirim pesan Telegram.';
        setNotice({ kind: 'error', text: msg });
        toast.error(msg);
        return;
      }
      toast.success(`Terkirim ke ${json.data.sentCount} penerima Telegram.`);
    } catch {
      toast.error('Gagal menghubungi server.');
    } finally {
      setSendingType(null);
      setConfirmSend(null);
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
      toast.success(
        nextStatus === 'approved'
          ? `${recipient.name} disetujui.`
          : `${recipient.name} dinonaktifkan.`
      );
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
      toast.success('Penerima Telegram ditambahkan.');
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
  const approvedCount = recipients.filter((r) => r.status === 'approved').length;

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl">
            Bot Telegram
          </h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${
              connectionState === 'live'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-zinc-200 bg-white text-zinc-600'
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
            onClick={() => setConfirmSend({ type: 'morning' })}
            className="min-h-11 rounded-full border-[#D4D7DC] bg-white px-4 text-xs font-semibold text-[#232425] hover:bg-[#F3F4F6] lg:min-h-9"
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
            onClick={() => setConfirmSend({ type: 'evening' })}
            className="min-h-11 rounded-full bg-[#232425] px-4 text-xs font-semibold text-[#FAFAFA] hover:bg-black lg:min-h-9"
          >
            {sendingType === 'evening' ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="mr-1.5 h-3.5 w-3.5" />
            )}
            Kirim Sore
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
        <CardListSkeleton cards={4} />
      ) : payload ? (
        <>
          <TelegramRecipientsPanel
            recipients={recipients}
            pendingCount={pendingCount}
            sendingType={sendingType}
            onRefresh={() => void fetchConfig({ silent: true, syncForm: false })}
            onOpenAdd={() => setAddOpen(true)}
            onSendTest={(chatId) => {
              const rec = recipients.find((r) => r.chatId === chatId);
              setConfirmSend({
                type: 'all',
                chatId,
                recipientName: rec?.name,
              });
            }}
            onUpdateStatus={(rec, nextStatus) =>
              void handleUpdateRecipientStatus(rec, nextStatus)
            }
            onDelete={(rec) => void handleDeleteRecipient(rec)}
            addOpen={addOpen}
            onAddOpenChange={setAddOpen}
            newChatId={newChatId}
            onNewChatIdChange={setNewChatId}
            newChatName={newChatName}
            onNewChatNameChange={setNewChatName}
            addingRecipient={addingRecipient}
            onSubmitAdd={handleAddRecipient}
          />

          {/* Jadwal & Format Pesan + Pratinjau */}
          <div className="lg:hidden">
            <SegmentedTabs<'settings' | 'preview'>
              ariaLabel="Tampilan bot Telegram"
              fullWidth
              size="sm"
              value={mobileSection}
              onChange={setMobileSection}
              items={[
                { value: 'settings', label: 'Pengaturan' },
                { value: 'preview', label: 'Pratinjau Pesan' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <TelegramSettingsForm
              visible={mobileSection === 'settings'}
              timezone={timezone}
              setTimezone={setTimezone}
              activeDays={activeDays}
              setActiveDays={setActiveDays}
              morningEnabled={morningEnabled}
              setMorningEnabled={setMorningEnabled}
              morningTime={morningTime}
              setMorningTime={setMorningTime}
              eveningEnabled={eveningEnabled}
              setEveningEnabled={setEveningEnabled}
              eveningTime={eveningTime}
              setEveningTime={setEveningTime}
              skipIfNoAttendance={skipIfNoAttendance}
              setSkipIfNoAttendance={setSkipIfNoAttendance}
              morningTitle={morningTitle}
              setMorningTitle={setMorningTitle}
              eveningTitle={eveningTitle}
              setEveningTitle={setEveningTitle}
              footerNote={footerNote}
              setFooterNote={setFooterNote}
              savingConfig={savingConfig}
              onSubmit={handleSaveSettings}
            />

            <div
              className={`space-y-3 rounded-xl border border-zinc-200/90 bg-white p-4 sm:p-5 lg:col-span-6 ${
                mobileSection === 'preview' ? 'block' : 'hidden lg:block'
              }`}
            >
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
                    { value: 'all', label: 'Sore' },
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

      {/* Dialog Konfirmasi Kirim Telegram (UX-03) */}
      <Dialog
        open={Boolean(confirmSend)}
        onOpenChange={(open) => {
          if (!open && sendingType === null) setConfirmSend(null);
        }}
      >
        <DialogContent className="rounded-2xl border-black/[0.08] bg-white sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-[#232425]">
              Kirim Rekap Telegram Sekarang?
            </DialogTitle>
            <DialogDescription className="text-[#5F6368]">
              {confirmSend?.chatId
                ? `Pesan uji coba rekap lengkap akan dikirim ke ${confirmSend.recipientName ?? confirmSend.chatId}.`
                : `${
                    confirmSend?.type === 'morning'
                      ? 'Rekap Absen Masuk Pagi'
                      : 'Rekap Absensi Harian (Sore)'
                  } akan dikirim ke ${approvedCount} penerima aktif yang telah disetujui.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={sendingType !== null}
              onClick={() => setConfirmSend(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={sendingType !== null}
              onClick={() => {
                if (confirmSend) {
                  void handleSendNow(confirmSend.type, confirmSend.chatId);
                }
              }}
              className="bg-[#232425] text-[#FAFAFA] hover:bg-black"
            >
              {sendingType !== null ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Mengirim...
                </>
              ) : (
                'Ya, Kirim Sekarang'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
