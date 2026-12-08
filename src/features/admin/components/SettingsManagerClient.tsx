'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, Loader2, MapPin, Plus, Save, Send, Trash2 } from 'lucide-react';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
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
import type {
  AttendancePolicyConfig,
  OfficeLocation,
} from '@/lib/attendance/policyConfig';
import { parseGoogleMapsCoords } from '@/lib/geo/geofence';
import type { ApiResponse } from '@/types/attendance';

export function SettingsManagerClient() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingPush, setTestingPush] = useState<'morning' | 'evening' | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [companyName, setCompanyName] = useState('Absensi Karyawan');
  const [enforceSchedule, setEnforceSchedule] = useState(true);
  const [lockCheckInWindow, setLockCheckInWindow] = useState(false);
  const [lateAfterTime, setLateAfterTime] = useState('09:00');
  const [lockCheckOutBeforeStart, setLockCheckOutBeforeStart] = useState(true);
  const [checkInStartTime, setCheckInStartTime] = useState('08:30');
  const [checkInEndTime, setCheckInEndTime] = useState('09:00');
  const [checkOutStartTime, setCheckOutStartTime] = useState('17:00');

  const [enforceGeofence, setEnforceGeofence] = useState(true);
  const [maxGpsAccuracyMeters, setMaxGpsAccuracyMeters] = useState(100);
  const [officeLocations, setOfficeLocations] = useState<OfficeLocation[]>([]);
  const [mapsPasteInputs, setMapsPasteInputs] = useState<Record<string, string>>(
    {}
  );

  const [webPushEnabled, setWebPushEnabled] = useState(true);
  const [morningReminderTime, setMorningReminderTime] = useState('08:30');
  const [eveningReminderTime, setEveningReminderTime] = useState('17:00');
  const [subscriberCount, setSubscriberCount] = useState(0);

  const [enforceSingleDevicePerDay, setEnforceSingleDevicePerDay] =
    useState(true);
  const [photoRetentionDays, setPhotoRetentionDays] = useState(90);

  const applyPolicy = useCallback((p: AttendancePolicyConfig) => {
    setCompanyName(p.companyName);
    setEnforceSchedule(p.enforceSchedule);
    setLockCheckInWindow(p.lockCheckInWindow);
    setLateAfterTime(p.lateAfterTime);
    setLockCheckOutBeforeStart(p.lockCheckOutBeforeStart);
    setCheckInStartTime(p.checkInStartTime);
    setCheckInEndTime(p.checkInEndTime);
    setCheckOutStartTime(p.checkOutStartTime);
    setEnforceGeofence(p.enforceGeofence);
    setMaxGpsAccuracyMeters(p.maxGpsAccuracyMeters);
    setOfficeLocations(p.officeLocations);
    setWebPushEnabled(p.webPushEnabled);
    setMorningReminderTime(p.morningReminderTime);
    setEveningReminderTime(p.eveningReminderTime);
    setEnforceSingleDevicePerDay(p.enforceSingleDevicePerDay);
    setPhotoRetentionDays(p.photoRetentionDays);
  }, []);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/settings', { cache: 'no-store' });
      const json = (await res.json()) as ApiResponse<{
        policy: AttendancePolicyConfig;
        subscriberCount?: number;
      }>;
      if (!res.ok || !json.success || !json.data) {
        setError(json.error ?? 'Gagal memuat pengaturan.');
        return;
      }
      applyPolicy(json.data.policy);
      setSubscriberCount(json.data.subscriberCount ?? 0);
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setLoading(false);
    }
  }, [applyPolicy]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSettings();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSettings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName,
          enforceSchedule,
          lockCheckInWindow,
          lateAfterTime,
          lockCheckOutBeforeStart,
          checkInStartTime,
          checkInEndTime,
          checkOutStartTime,
          enforceGeofence,
          maxGpsAccuracyMeters,
          officeLocations,
          webPushEnabled,
          morningReminderTime,
          eveningReminderTime,
          enforceSingleDevicePerDay,
          photoRetentionDays,
        }),
      });
      const json = (await res.json()) as ApiResponse<{
        policy: AttendancePolicyConfig;
      }>;
      if (!res.ok || !json.success || !json.data) {
        setError(json.error ?? 'Gagal menyimpan pengaturan.');
        return;
      }
      applyPolicy(json.data.policy);
      setNotice('Pengaturan berhasil disimpan.');
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestPush = async (type: 'morning' | 'evening') => {
    setTestingPush(type);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      });
      const json = (await res.json()) as ApiResponse<{
        sent: number;
        failed: number;
        totalSubscribers: number;
      }>;
      if (!res.ok || !json.success || !json.data) {
        setError(json.error ?? 'Gagal mengirim tes notifikasi.');
        return;
      }
      setNotice(
        `Tes notifikasi ${type === 'morning' ? 'pagi' : 'pulang'} terkirim ke ${json.data.sent}/${json.data.totalSubscribers} perangkat.`
      );
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setTestingPush(null);
    }
  };

  const updateOffice = (
    idx: number,
    patch: Partial<OfficeLocation>
  ) => {
    setOfficeLocations((prev) =>
      prev.map((o, i) => (i === idx ? { ...o, ...patch } : o))
    );
  };

  const addOffice = () => {
    const nextNum = officeLocations.length + 1;
    setOfficeLocations((prev) => [
      ...prev,
      {
        id: `kantor-${Date.now()}`,
        name: `Kantor Cabang ${nextNum}`,
        latitude: 1.1843826,
        longitude: 124.5738108,
        radiusMeters: 50,
        enabled: true,
      },
    ]);
  };

  const removeOffice = (idx: number) => {
    if (officeLocations.length <= 1) return;
    setOfficeLocations((prev) => prev.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-950">
          Pengaturan
        </h1>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-zinc-200/90 bg-white p-12">
          <LoadingSpinner label="Memuat pengaturan..." />
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* 1. Identitas & Jam Absensi */}
            <div className="space-y-4 rounded-xl border border-zinc-200/90 bg-white p-5 lg:col-span-6">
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
                  placeholder="Absensi Karyawan"
                  className="h-9 border-zinc-200 bg-white text-xs"
                  required
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-zinc-200/80 px-3 py-2.5">
                <span className="text-xs font-medium text-zinc-800">
                  Terapkan aturan jam kerja &amp; terlambat
                </span>
                <button
                  type="button"
                  onClick={() => setEnforceSchedule((prev) => !prev)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    enforceSchedule
                      ? 'bg-[#18181B] text-white'
                      : 'bg-zinc-100 text-zinc-500'
                  }`}
                >
                  {enforceSchedule ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="late-after"
                    className="text-xs font-medium text-zinc-600"
                  >
                    Batas Tepat Waktu (Masuk)
                  </Label>
                  <Input
                    id="late-after"
                    type="time"
                    disabled={!enforceSchedule}
                    value={lateAfterTime}
                    onChange={(e) => setLateAfterTime(e.target.value)}
                    className="h-9 border-zinc-200 bg-white text-xs"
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
                  <Input
                    id="checkout-start"
                    type="time"
                    disabled={!enforceSchedule || !lockCheckOutBeforeStart}
                    value={checkOutStartTime}
                    onChange={(e) => setCheckOutStartTime(e.target.value)}
                    className="h-9 border-zinc-200 bg-white text-xs"
                    required
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-zinc-200/80 px-3 py-2.5">
                <span className="text-xs font-medium text-zinc-800">
                  Kunci absen pulang sebelum jamnya
                </span>
                <button
                  type="button"
                  disabled={!enforceSchedule}
                  onClick={() => setLockCheckOutBeforeStart((prev) => !prev)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    enforceSchedule && lockCheckOutBeforeStart
                      ? 'bg-[#18181B] text-white'
                      : 'bg-zinc-100 text-zinc-500'
                  }`}
                >
                  {lockCheckOutBeforeStart ? 'Dikunci' : 'Bebas'}
                </button>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-zinc-200/80 px-3 py-2.5">
                <span className="text-xs font-medium text-zinc-800">
                  Batasi rentang jam absen masuk
                </span>
                <button
                  type="button"
                  disabled={!enforceSchedule}
                  onClick={() => setLockCheckInWindow((prev) => !prev)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    enforceSchedule && lockCheckInWindow
                      ? 'bg-[#18181B] text-white'
                      : 'bg-zinc-100 text-zinc-500'
                  }`}
                >
                  {lockCheckInWindow ? 'Dibatasi' : 'Masuk Bebas'}
                </button>
              </div>

              {enforceSchedule && lockCheckInWindow && (
                <div className="grid grid-cols-2 gap-3 rounded-lg bg-zinc-50 p-3">
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="checkin-start"
                      className="text-xs font-medium text-zinc-600"
                    >
                      Masuk Buka
                    </Label>
                    <Input
                      id="checkin-start"
                      type="time"
                      value={checkInStartTime}
                      onChange={(e) => setCheckInStartTime(e.target.value)}
                      className="h-9 border-zinc-200 bg-white text-xs"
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
                    <Input
                      id="checkin-end"
                      type="time"
                      value={checkInEndTime}
                      onChange={(e) => setCheckInEndTime(e.target.value)}
                      className="h-9 border-zinc-200 bg-white text-xs"
                      required
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 2. Pengingat Web & Keamanan */}
            <div className="space-y-4 lg:col-span-6">
              <div className="space-y-4 rounded-xl border border-zinc-200/90 bg-white p-5">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-950">
                    <Bell className="h-4 w-4 text-zinc-500" />
                    Pengingat Notifikasi Web
                  </h2>
                  <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700">
                    {subscriberCount} perangkat aktif
                  </span>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-zinc-200/80 px-3 py-2.5">
                  <span className="text-xs font-medium text-zinc-800">
                    Kirim pengingat pagi &amp; pulang ke HP karyawan
                  </span>
                  <button
                    type="button"
                    onClick={() => setWebPushEnabled((prev) => !prev)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      webPushEnabled
                        ? 'bg-[#18181B] text-white'
                        : 'bg-zinc-100 text-zinc-500'
                    }`}
                  >
                    {webPushEnabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="push-morning"
                      className="text-xs font-medium text-zinc-600"
                    >
                      Pengingat Masuk
                    </Label>
                    <Input
                      id="push-morning"
                      type="time"
                      disabled={!webPushEnabled}
                      value={morningReminderTime}
                      onChange={(e) => setMorningReminderTime(e.target.value)}
                      className="h-9 border-zinc-200 bg-white text-xs"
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
                    <Input
                      id="push-evening"
                      type="time"
                      disabled={!webPushEnabled}
                      value={eveningReminderTime}
                      onChange={(e) => setEveningReminderTime(e.target.value)}
                      className="h-9 border-zinc-200 bg-white text-xs"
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
              </div>

              <div className="space-y-4 rounded-xl border border-zinc-200/90 bg-white p-5">
                <h2 className="border-b border-zinc-100 pb-3 text-sm font-semibold text-zinc-950">
                  Keamanan &amp; Penyimpanan
                </h2>

                <div className="flex items-center justify-between rounded-lg border border-zinc-200/80 px-3 py-2.5">
                  <span className="text-xs font-medium text-zinc-800">
                    Kunci 1 perangkat per orang per hari
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEnforceSingleDevicePerDay((prev) => !prev)
                    }
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      enforceSingleDevicePerDay
                        ? 'bg-[#18181B] text-white'
                        : 'bg-zinc-100 text-zinc-500'
                    }`}
                  >
                    {enforceSingleDevicePerDay ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-zinc-600">
                    Retensi Foto Storage
                  </Label>
                  <Select
                    value={String(photoRetentionDays)}
                    onValueChange={(v) => {
                      if (v !== null) {
                        setPhotoRetentionDays(Number.parseInt(v, 10));
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 border-zinc-200 bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="30">30 Hari</SelectItem>
                      <SelectItem value="60">60 Hari</SelectItem>
                      <SelectItem value="90">90 Hari</SelectItem>
                      <SelectItem value="180">180 Hari</SelectItem>
                      <SelectItem value="0">
                        Nonaktif (Simpan Selamanya)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Lokasi Kantor (Geofencing) */}
          <div className="space-y-4 rounded-xl border border-zinc-200/90 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-zinc-500" />
                <h2 className="text-sm font-semibold text-zinc-950">
                  Lokasi Kantor (Geofencing)
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEnforceGeofence((prev) => !prev)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                    enforceGeofence
                      ? 'bg-[#18181B] text-white'
                      : 'bg-zinc-100 text-zinc-500'
                  }`}
                >
                  {enforceGeofence ? 'Geofence Aktif' : 'Bebas Lokasi'}
                </button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addOffice}
                  className="h-8 text-xs"
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Tambah Kantor
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {officeLocations.map((office, idx) => (
                <div
                  key={office.id}
                  className="space-y-3 rounded-xl border border-zinc-200/80 bg-zinc-50/50 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Input
                      value={office.name}
                      onChange={(e) =>
                        updateOffice(idx, { name: e.target.value })
                      }
                      aria-label={`Nama kantor ${idx + 1}`}
                      className="h-8 border-zinc-200 bg-white text-xs font-semibold"
                      required
                    />
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateOffice(idx, { enabled: !office.enabled })
                        }
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          office.enabled
                            ? 'bg-emerald-600 text-white'
                            : 'bg-zinc-200 text-zinc-600'
                        }`}
                      >
                        {office.enabled ? 'Aktif' : 'Off'}
                      </button>
                      {officeLocations.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeOffice(idx)}
                          aria-label={`Hapus ${office.name}`}
                          className="rounded-md p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-zinc-500">
                        Latitude
                      </Label>
                      <Input
                        type="number"
                        step="any"
                        value={office.latitude}
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            updateOffice(idx, { latitude: v });
                          }
                        }}
                        className="h-8 border-zinc-200 bg-white font-mono text-xs"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-zinc-500">
                        Longitude
                      </Label>
                      <Input
                        type="number"
                        step="any"
                        value={office.longitude}
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            updateOffice(idx, { longitude: v });
                          }
                        }}
                        className="h-8 border-zinc-200 bg-white font-mono text-xs"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-zinc-500">
                        Radius (m)
                      </Label>
                      <Input
                        type="number"
                        min={5}
                        max={5000}
                        value={office.radiusMeters}
                        onChange={(e) => {
                          const v = Number.parseInt(e.target.value, 10);
                          if (Number.isFinite(v)) {
                            updateOffice(idx, { radiusMeters: v });
                          }
                        }}
                        className="h-8 border-zinc-200 bg-white text-xs"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] text-zinc-500">
                      Tempel Link Google Maps / Koordinat
                    </Label>
                    <Input
                      type="text"
                      value={mapsPasteInputs[office.id] ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setMapsPasteInputs((prev) => ({
                          ...prev,
                          [office.id]: raw,
                        }));
                        const parsed = parseGoogleMapsCoords(raw);
                        if (parsed) {
                          updateOffice(idx, {
                            latitude: parsed.latitude,
                            longitude: parsed.longitude,
                          });
                        }
                      }}
                      placeholder="https://www.google.com/maps?q=..."
                      className="h-8 border-zinc-200 bg-white text-[11px]"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-100 pt-3">
              <div className="flex items-center gap-3">
                <Label
                  htmlFor="max-gps-acc"
                  className="text-xs font-medium text-zinc-600"
                >
                  Batas Akurasi GPS Maksimal (meter)
                </Label>
                <Input
                  id="max-gps-acc"
                  type="number"
                  min={0}
                  max={5000}
                  value={maxGpsAccuracyMeters}
                  onChange={(e) => {
                    const v = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(v)) {
                      setMaxGpsAccuracyMeters(v);
                    }
                  }}
                  className="h-8 w-24 border-zinc-200 bg-white text-xs"
                  required
                />
              </div>

              <Button
                type="submit"
                disabled={saving}
                className="h-9 bg-[#18181B] px-5 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                {saving ? (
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
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
