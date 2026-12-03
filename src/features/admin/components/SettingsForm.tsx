'use client';

import { useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { SUPPORTED_TIMEZONES } from '@/lib/constants';
import { formatTimeShort } from '@/lib/date/timeHelper';
import type { ApiResponse, AppSettings } from '@/types/attendance';

export function SettingsForm() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [officeName, setOfficeName] = useState('Lokasi Utama');
  const [officeLat, setOfficeLat] = useState('-5.147665');
  const [officeLng, setOfficeLng] = useState('119.432732');
  const [radiusMeters, setRadiusMeters] = useState('100');

  const [openTime, setOpenTime] = useState('06:00');
  const [workStartTime, setWorkStartTime] = useState('08:00');
  const [lateTolerance, setLateTolerance] = useState('15');

  const [checkoutOpenTime, setCheckoutOpenTime] = useState('12:00');
  const [workEndTime, setWorkEndTime] = useState('17:00');
  const [closeTime, setCloseTime] = useState('21:00');
  const [minCheckoutMinutes, setMinCheckoutMinutes] = useState('15');

  const [timezone, setTimezone] = useState('Asia/Makassar');
  const [requirePin, setRequirePin] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const res = await fetch('/api/admin/settings', { cache: 'no-store' });
        const json = (await res.json()) as ApiResponse<AppSettings>;
        if (!res.ok || !json.success || !json.data) {
          if (!cancelled) {
            setError(json.error ?? 'Gagal memuat pengaturan.');
          }
          return;
        }
        if (cancelled) return;
        const s = json.data;
        setOfficeName(s.office_name);
        setOfficeLat(String(s.office_lat));
        setOfficeLng(String(s.office_lng));
        setRadiusMeters(String(s.radius_meters));
        setOpenTime(formatTimeShort(s.open_time));
        setWorkStartTime(formatTimeShort(s.work_start_time));
        setLateTolerance(String(s.late_tolerance_minutes));
        setCheckoutOpenTime(formatTimeShort(s.checkout_open_time));
        setWorkEndTime(formatTimeShort(s.work_end_time));
        setCloseTime(formatTimeShort(s.close_time));
        setMinCheckoutMinutes(String(s.min_checkout_minutes));
        setTimezone(s.timezone);
        setRequirePin(s.require_pin);
      } catch {
        if (!cancelled) setError('Gagal terhubung ke server.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          office_name: officeName,
          office_lat: Number(officeLat),
          office_lng: Number(officeLng),
          radius_meters: Number(radiusMeters),
          open_time: openTime,
          work_start_time: workStartTime,
          late_tolerance_minutes: Number(lateTolerance),
          checkout_open_time: checkoutOpenTime,
          work_end_time: workEndTime,
          close_time: closeTime,
          min_checkout_minutes: Number(minCheckoutMinutes),
          timezone,
          require_pin: requirePin,
        }),
      });

      const json = (await res.json()) as ApiResponse<AppSettings>;
      if (!res.ok || !json.success) {
        setError(json.error ?? 'Gagal menyimpan pengaturan.');
        return;
      }

      setSuccessMsg('Pengaturan lokasi dan jam absen berhasil disimpan.');
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10">
        <LoadingSpinner label="Memuat pengaturan lokasi & jam kerja..." />
      </div>
    );
  }

  const selectedTzLabel =
    SUPPORTED_TIMEZONES.find((tz) => tz.value === timezone)?.label ?? timezone;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Pengaturan Instansi &amp; Jam Laporan
        </h1>
        <p className="text-sm text-slate-500">
          Atur nama instansi, zona waktu, dan standar jam laporan absensi. Lokasi
          karyawan dideteksi otomatis dari GPS perangkat masing-masing.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900">
          {successMsg}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
        <Card className="border-slate-200 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base">Identitas Instansi</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="office-name">Nama Instansi / Perusahaan</Label>
              <Input
                id="office-name"
                value={officeName}
                onChange={(e) => setOfficeName(e.target.value)}
                placeholder="Contoh: PT Maju Bersama"
                required
              />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base">
              Standar Jam Laporan (Penanda Tepat Waktu / Terlambat / Pulang Awal)
            </CardTitle>
            <p className="text-xs text-slate-500">
              Jam ini digunakan untuk memberi label status pada laporan Admin,
              tanpa memblokir anggota saat melakukan absen masuk maupun pulang.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="open-time">Jam Buka Absen Masuk</Label>
                <Input
                  id="open-time"
                  type="time"
                  value={openTime}
                  onChange={(e) => setOpenTime(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="work-start">Batas Masuk Tepat Waktu</Label>
                <Input
                  id="work-start"
                  type="time"
                  value={workStartTime}
                  onChange={(e) => setWorkStartTime(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="late-tol">Toleransi Terlambat (menit)</Label>
                <Input
                  id="late-tol"
                  type="number"
                  min={0}
                  max={180}
                  value={lateTolerance}
                  onChange={(e) => setLateTolerance(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="checkout-open">Jam Buka Absen Pulang</Label>
                <Input
                  id="checkout-open"
                  type="time"
                  value={checkoutOpenTime}
                  onChange={(e) => setCheckoutOpenTime(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="work-end">Jam Pulang Standar</Label>
                <Input
                  id="work-end"
                  type="time"
                  value={workEndTime}
                  onChange={(e) => setWorkEndTime(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="close-time">Jam Tutup Absen Harian</Label>
                <Input
                  id="close-time"
                  type="time"
                  value={closeTime}
                  onChange={(e) => setCloseTime(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="min-checkout">Jeda Min Masuk→Pulang (mnt)</Label>
                <Input
                  id="min-checkout"
                  type="number"
                  min={0}
                  max={720}
                  value={minCheckoutMinutes}
                  onChange={(e) => setMinCheckoutMinutes(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid gap-4 pt-2 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Zona Waktu</Label>
                <Select
                  value={timezone}
                  onValueChange={(val) => {
                    if (val) setTimezone(val);
                  }}
                >
                  <SelectTrigger className="h-10 w-full">
                    <SelectValue>{selectedTzLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {SUPPORTED_TIMEZONES.map((tz) => (
                      <SelectItem key={tz.value} value={tz.value}>
                        {tz.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    Wajib PIN 4 Digit
                  </p>
                  <p className="text-xs text-slate-500">
                    Mencegah titip absen dengan meminta PIN anggota
                  </p>
                </div>
                <Switch
                  checked={requirePin}
                  onCheckedChange={setRequirePin}
                  aria-label="Aktifkan PIN 4 digit"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Button
          type="submit"
          disabled={saving}
          className="min-h-11 bg-indigo-600 px-6 text-white hover:bg-indigo-700"
        >
          {saving ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Menyimpan...
            </>
          ) : (
            <>
              <Save className="mr-2 h-4 w-4" />
              Simpan Pengaturan
            </>
          )}
        </Button>
      </form>
    </div>
  );
}
