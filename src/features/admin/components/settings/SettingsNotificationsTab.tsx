'use client';

import { Bell, Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SettingToggleRow } from '@/components/ui/switch';
import { TimeInput24h } from '@/components/ui/time-input-24h';
import { InfoTooltip } from '@/components/ui/tooltip';

interface SettingsNotificationsTabProps {
  subscriberCount: number;
  webPushEnabled: boolean;
  setWebPushEnabled: (val: boolean) => void;
  morningReminderTime: string;
  setMorningReminderTime: (val: string) => void;
  eveningReminderTime: string;
  setEveningReminderTime: (val: string) => void;
  testingPush: 'morning' | 'evening' | null;
  handleTestPush: (type: 'morning' | 'evening') => Promise<void>;
  photoRetentionDays: number;
  setPhotoRetentionDays: (days: number) => void;
}

export function SettingsNotificationsTab({
  subscriberCount,
  webPushEnabled,
  setWebPushEnabled,
  morningReminderTime,
  setMorningReminderTime,
  eveningReminderTime,
  setEveningReminderTime,
  testingPush,
  handleTestPush,
  photoRetentionDays,
  setPhotoRetentionDays,
}: SettingsNotificationsTabProps) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-5 lg:col-span-6">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-950">
            <Bell className="h-4 w-4 text-zinc-500" />
            Pengingat Notifikasi Web
          </h2>
          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700">
            {subscriberCount} perangkat aktif
          </span>
        </div>
        <p className="rounded-lg bg-zinc-50 px-3 py-2 text-[11px] leading-relaxed text-zinc-600">
          Mode Cerdas Aktif: Pengingat pagi hanya dikirim ke HP yang belum absen
          masuk, dan pengingat pulang hanya ke yang belum pulang (serta otomatis
          berhenti saat tanggal merah).
        </p>

        <SettingToggleRow
          label="Kirim pengingat pagi & pulang ke HP karyawan"
          checked={webPushEnabled}
          onCheckedChange={setWebPushEnabled}
          checkedLabel="Aktif"
          uncheckedLabel="Nonaktif"
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label
              htmlFor="push-morning"
              className="text-xs font-medium text-zinc-600"
            >
              Pengingat Masuk
            </Label>
            <TimeInput24h
              id="push-morning"
              disabled={!webPushEnabled}
              value={morningReminderTime}
              onChange={setMorningReminderTime}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label
              htmlFor="push-evening"
              className="text-xs font-medium text-zinc-600"
            >
              Pengingat Pulang
            </Label>
            <TimeInput24h
              id="push-evening"
              disabled={!webPushEnabled}
              value={eveningReminderTime}
              onChange={setEveningReminderTime}
              required
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={testingPush !== null || subscriberCount === 0}
            onClick={() => void handleTestPush('morning')}
            className="h-8 text-xs"
          >
            {testingPush === 'morning' ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="mr-1.5 h-3.5 w-3.5" />
            )}
            Tes Pagi
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={testingPush !== null || subscriberCount === 0}
            onClick={() => void handleTestPush('evening')}
            className="h-8 text-xs"
          >
            {testingPush === 'evening' ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="mr-1.5 h-3.5 w-3.5" />
            )}
            Tes Pulang
          </Button>
        </div>
        {subscriberCount === 0 && (
          <p className="text-xs text-zinc-600">
            Belum ada perangkat aktif yang menyalakan pengingat browser.
          </p>
        )}
      </div>

      <div className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-5 lg:col-span-6">
        <h2 className="border-b border-zinc-100 pb-3 text-sm font-semibold text-zinc-950">
          Keamanan &amp; Penyimpanan
        </h2>

        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <Label className="text-xs font-medium text-zinc-600">
              Retensi Foto Storage
            </Label>
            <InfoTooltip
              label="Penjelasan masa simpan foto"
              content="Foto absensi yang melewati batas hari akan dihapus otomatis oleh cron malam untuk menghemat Storage. Pilih Nonaktif agar foto disimpan selamanya."
            />
          </div>
          <Select
            value={String(photoRetentionDays)}
            onValueChange={(v) => {
              if (v !== null) {
                setPhotoRetentionDays(Number.parseInt(v, 10));
              }
            }}
          >
            <SelectTrigger className="h-9 w-full border-zinc-200 bg-white text-xs">
              <SelectValue>
                {photoRetentionDays === 0
                  ? 'Nonaktif (Simpan Selamanya)'
                  : `${photoRetentionDays} Hari`}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="30">30 Hari</SelectItem>
              <SelectItem value="60">60 Hari</SelectItem>
              <SelectItem value="90">90 Hari</SelectItem>
              <SelectItem value="180">180 Hari</SelectItem>
              <SelectItem value="0">Nonaktif (Simpan Selamanya)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  );
}
