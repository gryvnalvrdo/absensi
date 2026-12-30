'use client';

import { Clock, Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SettingToggleRow, Switch } from '@/components/ui/switch';
import { TimeInput24h } from '@/components/ui/time-input-24h';
import { getTimezoneShortLabel } from '@/lib/date/timeHelper';
import type {
  TelegramScheduleDays,
  TelegramTimezone,
} from '@/lib/telegram/scheduleConfig';

interface TelegramSettingsFormProps {
  visible: boolean;
  timezone: TelegramTimezone;
  setTimezone: (val: TelegramTimezone) => void;
  activeDays: TelegramScheduleDays;
  setActiveDays: (val: TelegramScheduleDays) => void;
  morningEnabled: boolean;
  setMorningEnabled: (val: boolean) => void;
  morningTime: string;
  setMorningTime: (val: string) => void;
  eveningEnabled: boolean;
  setEveningEnabled: (val: boolean) => void;
  eveningTime: string;
  setEveningTime: (val: string) => void;
  skipIfNoAttendance: boolean;
  setSkipIfNoAttendance: (val: boolean) => void;
  morningTitle: string;
  setMorningTitle: (val: string) => void;
  eveningTitle: string;
  setEveningTitle: (val: string) => void;
  footerNote: string;
  setFooterNote: (val: string) => void;
  savingConfig: boolean;
  onSubmit: (e: React.FormEvent) => Promise<void>;
}

export function TelegramSettingsForm({
  visible,
  timezone,
  setTimezone,
  activeDays,
  setActiveDays,
  morningEnabled,
  setMorningEnabled,
  morningTime,
  setMorningTime,
  eveningEnabled,
  setEveningEnabled,
  eveningTime,
  setEveningTime,
  skipIfNoAttendance,
  setSkipIfNoAttendance,
  morningTitle,
  setMorningTitle,
  eveningTitle,
  setEveningTitle,
  footerNote,
  setFooterNote,
  savingConfig,
  onSubmit,
}: TelegramSettingsFormProps) {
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

  return (
    <form
      onSubmit={(e) => void onSubmit(e)}
      className={`space-y-4 rounded-xl border border-zinc-200/90 bg-white p-4 sm:p-5 lg:col-span-6 ${
        visible ? 'block' : 'hidden lg:block'
      }`}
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
              <SelectItem value="Asia/Makassar">WITA (Makassar)</SelectItem>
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
                className={`text-xs font-medium ${
                  morningEnabled ? 'text-zinc-900' : 'text-zinc-600'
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
          <TimeInput24h
            id="morning-time"
            value={morningTime}
            disabled={!morningEnabled}
            onChange={setMorningTime}
            tzLabel={getTimezoneShortLabel(timezone)}
          />
        </div>

        <div className="space-y-2 rounded-xl border border-zinc-200/80 p-3">
          <div className="flex items-center justify-between gap-2">
            <Label
              htmlFor="evening-time"
              className="text-xs font-semibold text-zinc-900"
            >
              Rekap Sore
            </Label>
            <label className="inline-flex cursor-pointer items-center gap-2 select-none">
              <span
                className={`text-xs font-medium ${
                  eveningEnabled ? 'text-zinc-900' : 'text-zinc-600'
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
          <TimeInput24h
            id="evening-time"
            value={eveningTime}
            disabled={!eveningEnabled}
            onChange={setEveningTime}
            tzLabel={getTimezoneShortLabel(timezone)}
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

      <p className="rounded-lg bg-zinc-50 px-3 py-2 text-xs leading-relaxed text-zinc-600">
        Catatan: Rekap otomatis &amp; Web Push juga otomatis berhenti saat
        Tanggal Merah (diatur di Pengaturan → Umum &amp; Jadwal) dan di luar
        Hari Aktif, sementara karyawan tetap dapat absen di aplikasi.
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
          Judul Rekap Sore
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
          placeholder="Contoh: Pastikan absen pulang pukul 17:00"
          className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
        />
      </div>

      <Button
        type="submit"
        disabled={savingConfig}
        className="h-9 w-full bg-primary text-xs font-semibold text-white hover:bg-zinc-800"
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
  );
}
