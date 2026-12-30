'use client';

import { Check, Plus, RefreshCw, Trash2 } from 'lucide-react';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type {
  TelegramRecipient,
  TelegramRecipientStatus,
} from '@/lib/telegram/scheduleConfig';

function RecipientStatusBadge({ status }: { status: TelegramRecipientStatus }) {
  switch (status) {
    case 'approved':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Aktif
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/12 px-2.5 py-0.5 text-xs font-medium text-amber-800">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Menunggu
        </span>
      );
    case 'blocked':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-500/10 px-2.5 py-0.5 text-xs font-medium text-zinc-600">
          <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
          Nonaktif
        </span>
      );
  }
}

interface TelegramRecipientsPanelProps {
  recipients: TelegramRecipient[];
  pendingCount: number;
  sendingType: string | null;
  onRefresh: () => void;
  onOpenAdd: () => void;
  onSendTest: (chatId: string) => void;
  onUpdateStatus: (
    recipient: TelegramRecipient,
    nextStatus: TelegramRecipientStatus
  ) => void;
  onDelete: (recipient: TelegramRecipient) => void;

  addOpen: boolean;
  onAddOpenChange: (open: boolean) => void;
  newChatId: string;
  onNewChatIdChange: (val: string) => void;
  newChatName: string;
  onNewChatNameChange: (val: string) => void;
  addingRecipient: boolean;
  onSubmitAdd: (e: React.FormEvent) => Promise<void>;
}

export function TelegramRecipientsPanel({
  recipients,
  pendingCount,
  sendingType,
  onRefresh,
  onOpenAdd,
  onSendTest,
  onUpdateStatus,
  onDelete,
  addOpen,
  onAddOpenChange,
  newChatId,
  onNewChatIdChange,
  newChatName,
  onNewChatNameChange,
  addingRecipient,
  onSubmitAdd,
}: TelegramRecipientsPanelProps) {
  const renderRecipientActions = (rec: TelegramRecipient) => (
    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
      {rec.status === 'pending' && (
        <Button
          type="button"
          size="sm"
          onClick={() => onUpdateStatus(rec, 'approved')}
          className="h-8 bg-primary px-2.5 text-xs text-white hover:bg-zinc-800"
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
            onClick={() => onSendTest(rec.chatId)}
            className="h-8 border-zinc-200 bg-white px-2.5 text-xs text-zinc-700 hover:bg-zinc-50"
          >
            Tes
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onUpdateStatus(rec, 'blocked')}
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
          onClick={() => onUpdateStatus(rec, 'approved')}
          className="h-8 border-zinc-200 bg-white px-2.5 text-xs text-zinc-800 hover:bg-zinc-50"
        >
          Aktifkan
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onDelete(rec)}
        aria-label={`Hapus ${rec.name}`}
        className="h-8 border-zinc-200 bg-white px-2 text-red-600 hover:bg-red-50 hover:text-red-700"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );

  return (
    <>
      <div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-zinc-950">
              Penerima &amp; Chat Masuk ({recipients.length})
            </h2>
            {pendingCount > 0 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                {pendingCount} Menunggu
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={onRefresh}
              aria-label="Muat ulang"
              className="h-8 w-8 border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={onOpenAdd}
              className="h-8 bg-primary px-3 text-xs font-semibold text-white hover:bg-zinc-800"
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Tambah ID
            </Button>
          </div>
        </div>

        <div className="border-b border-zinc-100 bg-zinc-50/70 px-4 py-2.5 text-xs leading-relaxed text-zinc-600">
          <strong className="text-zinc-900">Cara menghubungkan penerima:</strong>{' '}
          1. Buka bot Telegram perusahaan atau tambahkan bot ke grup.{' '}
          2. Kirim pesan{' '}
          <code className="rounded bg-zinc-200/70 px-1 py-0.5 text-zinc-900">
            /id
          </code>{' '}
          di chat tersebut.{' '}
          3. Klik Setujui di daftar di bawah, atau salin Chat ID lalu tekan Tambah ID.
        </div>

        {/* Mobile Cards */}
        <div className="divide-y divide-zinc-100 md:hidden">
          {recipients.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-zinc-600">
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
              <TableRow className="border-b border-zinc-200/80 bg-zinc-50/60 hover:bg-zinc-50/60">
                <TableHead className="h-10 pl-4 text-[13px] font-medium text-zinc-500">
                  Akun / Grup
                </TableHead>
                <TableHead className="h-10 text-[13px] font-medium text-zinc-500">
                  Chat ID
                </TableHead>
                <TableHead className="h-10 text-[13px] font-medium text-zinc-500">
                  Status
                </TableHead>
                <TableHead className="h-10 pr-4 text-right text-[13px] font-medium text-zinc-500">
                  Aksi
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recipients.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="py-8 text-center text-sm text-zinc-600"
                  >
                    Belum ada Chat ID masuk. Minta rekan chat ke bot Telegram absensi GMM.
                  </TableCell>
                </TableRow>
              ) : (
                recipients.map((rec) => (
                  <TableRow
                    key={rec.chatId}
                    className={`border-b border-zinc-100/90 transition-colors hover:bg-zinc-50/70 ${
                      rec.status === 'pending' ? 'bg-amber-50/30' : ''
                    }`}
                  >
                    <TableCell className="py-3 pl-4">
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
                    <TableCell className="py-3 text-xs tabular-nums text-zinc-700">
                      {rec.chatId}
                    </TableCell>
                    <TableCell className="py-3">
                      <RecipientStatusBadge status={rec.status} />
                    </TableCell>
                    <TableCell className="py-3 pr-4 text-right">
                      {renderRecipientActions(rec)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <Dialog open={addOpen} onOpenChange={onAddOpenChange}>
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-zinc-950">
              Tambah Penerima Telegram
            </DialogTitle>
            <DialogDescription className="text-zinc-500">
              Masukkan Chat ID atau tunggu mereka chat bot untuk muncul otomatis.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void onSubmitAdd(e)} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="add-chat-id">Chat ID</Label>
              <Input
                id="add-chat-id"
                value={newChatId}
                onChange={(e) => onNewChatIdChange(e.target.value)}
                placeholder="Contoh: 123456789 atau -100..."
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-chat-name">Nama Penerima / Grup</Label>
              <Input
                id="add-chat-name"
                value={newChatName}
                onChange={(e) => onNewChatNameChange(e.target.value)}
                placeholder="HRD Pusat"
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onAddOpenChange(false)}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={addingRecipient}
                className="bg-primary text-white hover:bg-zinc-800"
              >
                {addingRecipient ? 'Menyimpan...' : 'Simpan'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
