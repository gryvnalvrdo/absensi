'use client';

import { CalendarOff, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DateInputId } from '@/components/ui/date-input-id';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SettingToggleRow } from '@/components/ui/switch';
import { TimeInput24h } from '@/components/ui/time-input-24h';
import {
  hasFullSkbCalendarForYear,
  type NationalHolidayEntry,
} from '@/lib/attendance/nationalHolidays';
import type { OfficeHoliday } from '@/lib/attendance/policyConfig';
import { formatDateId } from '@/lib/date/timeHelper';

interface SettingsGeneralTabProps {
  companyName: string;
  setCompanyName: (val: string) => void;
  enforceSchedule: boolean;
  setEnforceSchedule: (val: boolean) => void;
  lateAfterTime: string;
  setLateAfterTime: (val: string) => void;
  checkOutStartTime: string;
  setCheckOutStartTime: (val: string) => void;
  lockCheckOutBeforeStart: boolean;
  setLockCheckOutBeforeStart: (val: boolean) => void;
  lockCheckInWindow: boolean;
  setLockCheckInWindow: (val: boolean) => void;
  checkInStartTime: string;
  setCheckInStartTime: (val: string) => void;
  checkInEndTime: string;
  setCheckInEndTime: (val: string) => void;
  useNationalHolidays: boolean;
  setUseNationalHolidays: (val: boolean) => void;
  includeCutiBersama: boolean;
  setIncludeCutiBersama: (val: boolean) => void;
  nationalCalendarYear: number;
  setNationalCalendarYear: (yr: number) => void;
  baseCalendarYear: number;
  nationalHolidaysForYear: NationalHolidayEntry[];
  customHolidayDates: Set<string>;
  excludedHolidayDateSet: Set<string>;
  calendarToday: string;
  handleToggleNationalHolidayExclusion: (date: string) => void;
  newHolidayDate: string;
  setNewHolidayDate: (val: string) => void;
  newHolidayName: string;
  setNewHolidayName: (val: string) => void;
  handleAddHoliday: () => void;
  holidays: OfficeHoliday[];
  handleRemoveHoliday: (date: string) => void;
}

export function SettingsGeneralTab({
  companyName,
  setCompanyName,
  enforceSchedule,
  setEnforceSchedule,
  lateAfterTime,
  setLateAfterTime,
  checkOutStartTime,
  setCheckOutStartTime,
  lockCheckOutBeforeStart,
  setLockCheckOutBeforeStart,
  lockCheckInWindow,
  setLockCheckInWindow,
  checkInStartTime,
  setCheckInStartTime,
  checkInEndTime,
  setCheckInEndTime,
  useNationalHolidays,
  setUseNationalHolidays,
  includeCutiBersama,
  setIncludeCutiBersama,
  nationalCalendarYear,
  setNationalCalendarYear,
  baseCalendarYear,
  nationalHolidaysForYear,
  customHolidayDates,
  excludedHolidayDateSet,
  calendarToday,
  handleToggleNationalHolidayExclusion,
  newHolidayDate,
  setNewHolidayDate,
  newHolidayName,
  setNewHolidayName,
  handleAddHoliday,
  holidays,
  handleRemoveHoliday,
}: SettingsGeneralTabProps) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* 1. Identitas & Jam Absensi */}
      <div className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-5 lg:col-span-6">
        <h2 className="border-b border-zinc-100 pb-3 text-sm font-semibold text-zinc-950">
          Identitas &amp; Jam Absensi
        </h2>

        <div className="space-y-1.5">
          <Label
            htmlFor="company-name"
            className="text-xs font-medium text-zinc-600"
          >
            Nama Perusahaan / Header Web
          </Label>
          <Input
            id="company-name"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="Absensi GMM"
            className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
            required
          />
        </div>

        <SettingToggleRow
          label="Terapkan aturan jam kerja & terlambat"
          description="Menandai keterlambatan dan menerapkan batas jam pulang."
          checked={enforceSchedule}
          onCheckedChange={setEnforceSchedule}
          checkedLabel="Aktif"
          uncheckedLabel="Nonaktif"
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label
              htmlFor="late-after"
              className="text-xs font-medium text-zinc-600"
            >
              Batas Tepat Waktu (Masuk)
            </Label>
            <TimeInput24h
              id="late-after"
              disabled={!enforceSchedule}
              value={lateAfterTime}
              onChange={setLateAfterTime}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="checkout-start"
              className="text-xs font-medium text-zinc-600"
            >
              Jam Pulang Mulai
            </Label>
            <TimeInput24h
              id="checkout-start"
              disabled={!enforceSchedule || !lockCheckOutBeforeStart}
              value={checkOutStartTime}
              onChange={setCheckOutStartTime}
              required
            />
          </div>
        </div>

        <SettingToggleRow
          label="Kunci absen pulang sebelum jamnya"
          description="Karyawan hanya bisa absen pulang setelah jam pulang mulai (kecuali hari Sabtu: absen pulang selalu fleksibel)."
          checked={lockCheckOutBeforeStart}
          disabled={!enforceSchedule}
          onCheckedChange={setLockCheckOutBeforeStart}
          checkedLabel="Dikunci"
          uncheckedLabel="Bebas"
        />

        <SettingToggleRow
          label="Batasi rentang jam absen masuk"
          description="Jika nonaktif, absen masuk tetap terbuka sepanjang hari."
          checked={lockCheckInWindow}
          disabled={!enforceSchedule}
          onCheckedChange={setLockCheckInWindow}
          checkedLabel="Dibatasi"
          uncheckedLabel="Masuk Bebas"
        />

        {enforceSchedule && lockCheckInWindow && (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200/70 bg-zinc-50 p-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label
                htmlFor="checkin-start"
                className="text-xs font-medium text-zinc-600"
              >
                Masuk Buka
              </Label>
              <TimeInput24h
                id="checkin-start"
                value={checkInStartTime}
                onChange={setCheckInStartTime}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor="checkin-end"
                className="text-xs font-medium text-zinc-600"
              >
                Masuk Tutup
              </Label>
              <TimeInput24h
                id="checkin-end"
                value={checkInEndTime}
                onChange={setCheckInEndTime}
                required
              />
            </div>
          </div>
        )}
      </div>

      {/* Hari Libur & Tanggal Merah */}
      <div className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-5 lg:col-span-6">
        <div className="border-b border-zinc-100 pb-3">
          <h2
            id="hari-libur"
            className="flex scroll-mt-20 items-center gap-2 text-sm font-semibold text-zinc-950"
          >
            <CalendarOff className="h-4 w-4 text-zinc-500" />
            Hari Libur &amp; Tanggal Merah
          </h2>
          <p className="mt-1 text-xs text-zinc-600">
            Pada tanggal libur, karyawan tetap bisa absen masuk/pulang (misal
            lembur atau tugas lapangan), namun rekap otomatis Telegram, pengingat
            Web Push, dan hitungan tidak hadir bulanan otomatis libur. Kalender
            HR berlaku Senin–Jumat. Tanggal yang telah berlalu terkunci.
          </p>
        </div>

        <div className="space-y-2.5">
          <SettingToggleRow
            label="Aktifkan kalender Libur Nasional Indonesia otomatis"
            description="Mengikuti jadwal SKB 3 Menteri resmi (2026–2027) serta hari libur tetap & Paskah tahun lainnya."
            checked={useNationalHolidays}
            onCheckedChange={setUseNationalHolidays}
            checkedLabel="Aktif"
            uncheckedLabel="Nonaktif"
          />

          <SettingToggleRow
            label="Sertakan Cuti Bersama (SKB 3 Menteri)"
            description="Jika aktif, tanggal cuti bersama pemerintah ikut dihitung sebagai tanggal merah."
            checked={includeCutiBersama}
            disabled={!useNationalHolidays}
            onCheckedChange={setIncludeCutiBersama}
            checkedLabel="Aktif"
            uncheckedLabel="Nonaktif"
          />
        </div>

        {useNationalHolidays && (
          <div className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-zinc-900">
                  Kalender Nasional {nationalCalendarYear}
                </span>
                <Badge
                  variant="outline"
                  className="border-zinc-200 bg-white text-xs font-medium text-zinc-600"
                >
                  {hasFullSkbCalendarForYear(nationalCalendarYear)
                    ? 'SKB 3 Menteri'
                    : 'Libur Tetap & Paskah'}
                </Badge>
              </div>
              <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-0.5">
                {[baseCalendarYear, baseCalendarYear + 1].map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setNationalCalendarYear(yr)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                      nationalCalendarYear === yr
                        ? 'bg-primary text-white'
                        : 'text-zinc-600 hover:bg-zinc-100'
                    }`}
                  >
                    {yr}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-56 divide-y divide-zinc-100 overflow-y-auto rounded-lg border border-zinc-200/80 bg-white">
              {nationalHolidaysForYear.map((h) => {
                const isCustomOverride = customHolidayDates.has(h.date);
                const isExcluded = excludedHolidayDateSet.has(h.date);
                const isPast = calendarToday ? h.date < calendarToday : false;

                return (
                  <div
                    key={`${h.date}-${h.kind}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-medium ${
                            isExcluded && !isCustomOverride
                              ? 'text-zinc-500 line-through'
                              : 'text-zinc-900'
                          }`}
                        >
                          {h.name}
                        </span>
                        {isCustomOverride ? (
                          <Badge
                            variant="outline"
                            className="border-sky-200 bg-sky-50 text-xs font-medium text-sky-700"
                          >
                            Diatur Manual
                          </Badge>
                        ) : isExcluded ? (
                          <Badge
                            variant="outline"
                            className="border-amber-200 bg-amber-50 text-xs font-medium text-amber-800"
                          >
                            Masuk Kerja
                          </Badge>
                        ) : h.kind === 'cuti_bersama' ? (
                          <Badge
                            variant="outline"
                            className="border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-600"
                          >
                            Cuti Bersama
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-xs text-zinc-600">
                        {formatDateId(`${h.date}T12:00:00Z`, 'UTC')}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isPast || isCustomOverride}
                      onClick={() => handleToggleNationalHolidayExclusion(h.date)}
                      className="h-8 shrink-0 border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                    >
                      {isExcluded ? 'Jadikan Libur' : 'Ubah Jadi Masuk'}
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-3 border-t border-zinc-100 pt-3">
          <p className="text-xs font-semibold text-zinc-900">
            Hari Libur Tambahan / Khusus Kantor
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="space-y-1 sm:w-40">
              <Label
                htmlFor="holiday-date"
                className="text-xs font-medium text-zinc-600"
              >
                Tanggal
              </Label>
              <DateInputId
                id="holiday-date"
                min={calendarToday}
                value={newHolidayDate}
                onChange={setNewHolidayDate}
                clearable
              />
            </div>
            <div className="flex-1 space-y-1">
              <Label
                htmlFor="holiday-name"
                className="text-[11px] font-medium text-zinc-600"
              >
                Keterangan Libur
              </Label>
              <Input
                id="holiday-name"
                type="text"
                value={newHolidayName}
                onChange={(e) => setNewHolidayName(e.target.value)}
                placeholder="Contoh: Libur Daerah / Cuti Bersama Kantor"
                maxLength={80}
                className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={handleAddHoliday}
              className="h-9 shrink-0 border-zinc-200 text-xs font-semibold"
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Tambah
            </Button>
          </div>

          {holidays.length === 0 ? (
            <p className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/50 py-4 text-center text-xs text-zinc-500">
              Belum ada hari libur khusus yang ditambahkan.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200/80">
              {holidays.map((h) => (
                <div
                  key={h.date}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-zinc-900">{h.name}</p>
                    <p className="text-[11px] text-zinc-500">
                      {formatDateId(`${h.date}T12:00:00Z`, 'UTC')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveHoliday(h.date)}
                    disabled={h.date < calendarToday}
                    aria-label={`Hapus libur ${h.name}`}
                    className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg p-1.5 text-[#5F6368] transition-colors hover:bg-[#FEF1EB] hover:text-[#BF3500] disabled:opacity-30 lg:min-h-8 lg:min-w-8"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
