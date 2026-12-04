'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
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
import type { AttendancePolicyConfig } from '@/lib/attendance/policyConfig';
import type { ApiResponse } from '@/types/attendance';

export function SettingsManagerClient() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [companyName, setCompanyName] = useState('Absensi Karyawan');
  const [enforceSchedule, setEnforceSchedule] = useState(true);
  const [checkInStartTime, setCheckInStartTime] = useState('08:30');
  const [checkInEndTime, setCheckInEndTime] = useState('09:00');
  const [checkOutStartTime, setCheckOutStartTime] = useState('17:00');
  const [enforceSingleDevicePerDay, setEnforceSingleDevicePerDay] =
    useState(true);
  const [photoRetentionDays, setPhotoRetentionDays] = useState(90);

  const applyPolicy = useCallback((p: AttendancePolicyConfig) => {
    setCompanyName(p.companyName);
    setEnforceSchedule(p.enforceSchedule);
    setCheckInStartTime(p.checkInStartTime);
    setCheckInEndTime(p.checkInEndTime);
    setCheckOutStartTime(p.checkOutStartTime);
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
      }>;
      if (!res.ok || !json.success || !json.data) {
        setError(json.error ?? 'Gagal memuat pengaturan.');
        return;
      }
      applyPolicy(json.data.policy);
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
          checkInStartTime,
          checkInEndTime,
          checkOutStartTime,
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

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold tracking-tight text-zinc-950">
        Pengaturan
      </h1>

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
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="grid grid-cols-1 gap-5 lg:grid-cols-12"
        >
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
                Kunci jam absen masuk &amp; pulang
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
                {enforceSchedule ? 'Aktif' : 'Fleksibel'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label
                  htmlFor="checkin-start"
                  className="text-xs font-medium text-zinc-600"
                >
                  Masuk Mulai
                </Label>
                <Input
                  id="checkin-start"
                  type="time"
                  disabled={!enforceSchedule}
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
                  Masuk Selesai
                </Label>
                <Input
                  id="checkin-end"
                  type="time"
                  disabled={!enforceSchedule}
                  value={checkInEndTime}
                  onChange={(e) => setCheckInEndTime(e.target.value)}
                  className="h-9 border-zinc-200 bg-white text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="checkout-start"
                  className="text-xs font-medium text-zinc-600"
                >
                  Pulang Mulai
                </Label>
                <Input
                  id="checkout-start"
                  type="time"
                  disabled={!enforceSchedule}
                  value={checkOutStartTime}
                  onChange={(e) => setCheckOutStartTime(e.target.value)}
                  className="h-9 border-zinc-200 bg-white text-xs"
                  required
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between space-y-4 rounded-xl border border-zinc-200/90 bg-white p-5 lg:col-span-6">
            <div className="space-y-4">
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
                    <SelectItem value="0">Nonaktif (Simpan Selamanya)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button
              type="submit"
              disabled={saving}
              className="h-9 w-full bg-[#18181B] text-xs font-semibold text-white hover:bg-zinc-800"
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
        </form>
      )}
    </div>
  );
}
