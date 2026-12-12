'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Bell,
  CalendarOff,
  Clock,
  Crosshair,
  ExternalLink,
  KeyRound,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Badge } from '@/components/ui/badge';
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
import { QuickAddAccountModal } from '@/features/admin/components/QuickAddAccountModal';
import {
  getIndonesianNationalHolidaysForYear,
  hasFullSkbCalendarForYear,
} from '@/lib/attendance/nationalHolidays';
import type {
  AttendancePolicyConfig,
  OfficeHoliday,
  OfficeLocation,
} from '@/lib/attendance/policyConfig';
import { formatDateId } from '@/lib/date/timeHelper';
import { parseGoogleMapsCoords } from '@/lib/geo/geofence';
import type { ApiResponse } from '@/types/attendance';

function normalizeOfficeForState(o: OfficeLocation): OfficeLocation {
  const fallbackMapsUrl = `https://www.google.com/maps?q=${o.latitude},${o.longitude}`;
  return {
    ...o,
    mapsUrl: o.mapsUrl && o.mapsUrl.trim().length > 0 ? o.mapsUrl.trim() : fallbackMapsUrl,
  };
}

function buildSettingsSnapshot(params: {
  companyName: string;
  enforceSchedule: boolean;
  lockCheckInWindow: boolean;
  lateAfterTime: string;
  lockCheckOutBeforeStart: boolean;
  checkInStartTime: string;
  checkInEndTime: string;
  checkOutStartTime: string;
  enforceGeofence: boolean;
  maxGpsAccuracyMeters: number;
  officeLocations: OfficeLocation[];
  holidays: OfficeHoliday[];
  useNationalHolidays: boolean;
  includeCutiBersama: boolean;
  excludedNationalHolidayDates: string[];
  webPushEnabled: boolean;
  morningReminderTime: string;
  eveningReminderTime: string;
  enforceSingleDevicePerDay: boolean;
  photoRetentionDays: number;
}): string {
  return JSON.stringify(params);
}

export function SettingsManagerClient() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingPush, setTestingPush] = useState<'morning' | 'evening' | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [pushUnavailable, setPushUnavailable] = useState(false);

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
  const [holidays, setHolidays] = useState<OfficeHoliday[]>([]);
  const [useNationalHolidays, setUseNationalHolidays] = useState(true);
  const [includeCutiBersama, setIncludeCutiBersama] = useState(false);
  const [excludedNationalHolidayDates, setExcludedNationalHolidayDates] =
    useState<string[]>([]);
  const [nationalCalendarYear, setNationalCalendarYear] = useState<number>(
    () => new Date().getFullYear()
  );
  const [calendarToday, setCalendarToday] = useState('');
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayName, setNewHolidayName] = useState('');
  const [activeTab, setActiveTab] = useState<
    'general' | 'locations' | 'notifications' | 'accounts'
  >('general');
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [resolvingIdx, setResolvingIdx] = useState<number | null>(null);
  const [resolveHintById, setResolveHintById] = useState<Record<string, string>>(
    {}
  );
  const [pendingNavHref, setPendingNavHref] = useState<string | null>(null);
  const bypassNavGuardRef = useRef(false);
  const resolveTimerRef = useRef<number | null>(null);

  const [webPushEnabled, setWebPushEnabled] = useState(true);
  const [morningReminderTime, setMorningReminderTime] = useState('08:30');
  const [eveningReminderTime, setEveningReminderTime] = useState('17:00');
  const [subscriberCount, setSubscriberCount] = useState(0);

  const [enforceSingleDevicePerDay, setEnforceSingleDevicePerDay] =
    useState(true);
  const [photoRetentionDays, setPhotoRetentionDays] = useState(90);

  const [adminAccounts, setAdminAccounts] = useState<
    Array<{
      userId: string;
      fullName: string;
      email: string;
      username: string | null;
      createdAt: string;
      isCurrentUser: boolean;
    }>
  >([]);
  const [addAdminOpen, setAddAdminOpen] = useState(false);
  const [deleteAdminTarget, setDeleteAdminTarget] = useState<{
    userId: string;
    fullName: string;
  } | null>(null);
  const [deletingAdmin, setDeletingAdmin] = useState(false);
  const [locatingIdx, setLocatingIdx] = useState<number | null>(null);
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [changePwError, setChangePwError] = useState<string | null>(null);

  const applyPolicy = useCallback((p: AttendancePolicyConfig) => {
    const normalizedOffices = p.officeLocations.map(normalizeOfficeForState);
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
    setOfficeLocations(normalizedOffices);
    setHolidays(p.holidays ?? []);
    setUseNationalHolidays(p.useNationalHolidays ?? true);
    setIncludeCutiBersama(p.includeCutiBersama ?? false);
    setExcludedNationalHolidayDates(p.excludedNationalHolidayDates ?? []);
    setWebPushEnabled(p.webPushEnabled);
    setMorningReminderTime(p.morningReminderTime);
    setEveningReminderTime(p.eveningReminderTime);
    setEnforceSingleDevicePerDay(p.enforceSingleDevicePerDay);
    setPhotoRetentionDays(p.photoRetentionDays);
    setResolveHintById({});
    setSavedSnapshot(
      buildSettingsSnapshot({
        companyName: p.companyName,
        enforceSchedule: p.enforceSchedule,
        lockCheckInWindow: p.lockCheckInWindow,
        lateAfterTime: p.lateAfterTime,
        lockCheckOutBeforeStart: p.lockCheckOutBeforeStart,
        checkInStartTime: p.checkInStartTime,
        checkInEndTime: p.checkInEndTime,
        checkOutStartTime: p.checkOutStartTime,
        enforceGeofence: p.enforceGeofence,
        maxGpsAccuracyMeters: p.maxGpsAccuracyMeters,
        officeLocations: normalizedOffices,
        holidays: p.holidays ?? [],
        useNationalHolidays: p.useNationalHolidays ?? true,
        includeCutiBersama: p.includeCutiBersama ?? false,
        excludedNationalHolidayDates: p.excludedNationalHolidayDates ?? [],
        webPushEnabled: p.webPushEnabled,
        morningReminderTime: p.morningReminderTime,
        eveningReminderTime: p.eveningReminderTime,
        enforceSingleDevicePerDay: p.enforceSingleDevicePerDay,
        photoRetentionDays: p.photoRetentionDays,
      })
    );
  }, []);

  const currentSnapshot = useMemo(
    () =>
      buildSettingsSnapshot({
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
        holidays,
        useNationalHolidays,
        includeCutiBersama,
        excludedNationalHolidayDates,
        webPushEnabled,
        morningReminderTime,
        eveningReminderTime,
        enforceSingleDevicePerDay,
        photoRetentionDays,
      }),
    [
      checkInEndTime,
      checkInStartTime,
      checkOutStartTime,
      companyName,
      enforceGeofence,
      enforceSchedule,
      enforceSingleDevicePerDay,
      eveningReminderTime,
      excludedNationalHolidayDates,
      holidays,
      includeCutiBersama,
      lateAfterTime,
      lockCheckInWindow,
      lockCheckOutBeforeStart,
      maxGpsAccuracyMeters,
      morningReminderTime,
      officeLocations,
      photoRetentionDays,
      useNationalHolidays,
      webPushEnabled,
    ]
  );

  const isDirty =
    !loading && savedSnapshot.length > 0 && currentSnapshot !== savedSnapshot;

  const loadAdminAccounts = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/accounts', { cache: 'no-store' });
      const json = (await res.json()) as ApiResponse<{
        accounts: Array<{
          userId: string;
          fullName: string;
          email: string;
          username: string | null;
          createdAt: string;
          isCurrentUser: boolean;
        }>;
      }>;
      if (res.ok && json.success && json.data) {
        setAdminAccounts(json.data.accounts);
      }
    } catch {
      // Abaikan error sementara saat memuat daftar admin
    }
  }, []);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    setLoadFailed(false);
    try {
      const [res] = await Promise.all([
        fetch('/api/admin/settings', { cache: 'no-store' }),
        loadAdminAccounts(),
      ]);
      const json = (await res.json()) as ApiResponse<{
        policy: AttendancePolicyConfig;
        subscriberCount?: number;
        pushSubscribersUnavailable?: boolean;
        calendarToday: string;
      }>;
      if (!res.ok || !json.success || !json.data) {
        setLoadFailed(true);
        setError(json.error ?? 'Gagal memuat pengaturan.');
        return;
      }
      setLoadFailed(false);
      setPushUnavailable(Boolean(json.data.pushSubscribersUnavailable));
      applyPolicy(json.data.policy);
      setSubscriberCount(json.data.subscriberCount ?? 0);
      setCalendarToday(json.data.calendarToday);
      const todayYear = Number.parseInt(
        json.data.calendarToday.slice(0, 4),
        10
      );
      if (Number.isInteger(todayYear)) {
        setNationalCalendarYear(todayYear);
      }
    } catch {
      setLoadFailed(true);
      setError('Gagal terhubung ke server.');
    } finally {
      setLoading(false);
    }
  }, [applyPolicy, loadAdminAccounts]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSettings();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSettings]);

  useEffect(() => {
    return () => {
      if (resolveTimerRef.current !== null) {
        window.clearTimeout(resolveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isDirty) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (bypassNavGuardRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };

    const handleDocumentClick = (e: MouseEvent) => {
      if (bypassNavGuardRef.current) return;
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;

      const rawHref = anchor.getAttribute('href');
      if (!rawHref || rawHref.startsWith('#')) return;

      let destUrl: URL;
      try {
        destUrl = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (destUrl.origin !== window.location.origin) return;

      const currentUrl = new URL(window.location.href);
      if (
        destUrl.pathname === currentUrl.pathname &&
        destUrl.search === currentUrl.search
      ) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      setPendingNavHref(`${destUrl.pathname}${destUrl.search}${destUrl.hash}`);
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('click', handleDocumentClick, true);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('click', handleDocumentClick, true);
    };
  }, [isDirty]);

  const saveSettings = async (): Promise<boolean> => {
    if (loadFailed || savedSnapshot.length === 0) {
      return false;
    }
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
          officeLocations: officeLocations.map((o) => ({
            ...o,
            mapsUrl:
              o.mapsUrl && o.mapsUrl.trim().length > 0
                ? o.mapsUrl.trim()
                : undefined,
          })),
          holidays,
          useNationalHolidays,
          includeCutiBersama,
          excludedNationalHolidayDates,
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
        return false;
      }
      applyPolicy(json.data.policy);
      setNotice('Pengaturan berhasil disimpan.');
      return true;
    } catch {
      setError('Gagal terhubung ke server.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSettings();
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
        mapsUrl: 'https://www.google.com/maps?q=1.1843826,124.5738108',
      },
    ]);
  };

  const removeOffice = (idx: number) => {
    if (officeLocations.length <= 1) return;
    setOfficeLocations((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleOfficeMapsInputChange = (
    idx: number,
    officeId: string,
    raw: string
  ) => {
    updateOffice(idx, { mapsUrl: raw });
    setResolveHintById((prev) => {
      if (!prev[officeId]) return prev;
      const next = { ...prev };
      delete next[officeId];
      return next;
    });

    const parsed = parseGoogleMapsCoords(raw);
    if (parsed) {
      updateOffice(idx, {
        mapsUrl: raw,
        latitude: parsed.latitude,
        longitude: parsed.longitude,
      });
      return;
    }

    if (resolveTimerRef.current !== null) {
      window.clearTimeout(resolveTimerRef.current);
      resolveTimerRef.current = null;
    }

    const trimmed = raw.trim();
    if (!/^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(trimmed)) {
      return;
    }

    resolveTimerRef.current = window.setTimeout(() => {
      setResolvingIdx(idx);
      void (async () => {
        try {
          const res = await fetch('/api/admin/locations/resolve-url', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: trimmed }),
          });
          const json = (await res.json()) as ApiResponse<{
            latitude: number;
            longitude: number;
            resolvedUrl: string;
          }>;
          if (res.ok && json.success && json.data) {
            setOfficeLocations((prev) =>
              prev.map((o, i) =>
                i === idx
                  ? {
                      ...o,
                      latitude: json.data!.latitude,
                      longitude: json.data!.longitude,
                      mapsUrl: trimmed,
                    }
                  : o
              )
            );
            setResolveHintById((prev) => ({
              ...prev,
              [officeId]: 'Koordinat berhasil diambil dari link pendek Maps.',
            }));
          } else {
            setResolveHintById((prev) => ({
              ...prev,
              [officeId]:
                json.error ??
                'Link pendek belum terbaca, tempel link Google Maps lengkap.',
            }));
          }
        } catch {
          setResolveHintById((prev) => ({
            ...prev,
            [officeId]: 'Gagal mengonversi link pendek Google Maps.',
          }));
        } finally {
          setResolvingIdx((cur) => (cur === idx ? null : cur));
        }
      })();
    }, 350);
  };

  const handleFillOfficeWithGps = (idx: number) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setError('Browser atau perangkat tidak mendukung GPS.');
      return;
    }
    setError(null);
    setLocatingIdx(idx);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(7));
        const lng = Number(pos.coords.longitude.toFixed(7));
        updateOffice(idx, {
          latitude: lat,
          longitude: lng,
          mapsUrl: `https://www.google.com/maps?q=${lat},${lng}`,
        });
        setNotice(
          `Koordinat ${officeLocations[idx]?.name ?? 'kantor'} diperbarui dari GPS. Klik Simpan Pengaturan untuk menyimpan.`
        );
        setLocatingIdx(null);
      },
      () => {
        setError(
          'Gagal membaca lokasi GPS saat ini. Pastikan izin lokasi aktif.'
        );
        setLocatingIdx(null);
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 }
    );
  };

  const handleDeleteAdminAccount = async () => {
    if (!deleteAdminTarget) return;
    setDeletingAdmin(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/accounts?userId=${encodeURIComponent(deleteAdminTarget.userId)}`,
        { method: 'DELETE' }
      );
      const json = (await res.json()) as ApiResponse<{ deletedUserId: string }>;
      if (!res.ok || !json.success) {
        setError(json.error ?? 'Gagal menghapus akun admin.');
        return;
      }
      setNotice(`Akun Admin "${deleteAdminTarget.fullName}" berhasil dihapus.`);
      setDeleteAdminTarget(null);
      await loadAdminAccounts();
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setDeletingAdmin(false);
    }
  };

  const handleAddHoliday = () => {
    const cleanDate = newHolidayDate.trim();
    const cleanName = newHolidayName.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      setError('Pilih tanggal hari libur yang valid.');
      return;
    }
    if (cleanDate < calendarToday) {
      setError('Tanggal libur yang telah berlalu tidak dapat diubah.');
      return;
    }
    if (cleanName.length < 1) {
      setError('Masukkan keterangan hari libur.');
      return;
    }
    setError(null);
    setHolidays((prev) => {
      const filtered = prev.filter((h) => h.date !== cleanDate);
      return [...filtered, { date: cleanDate, name: cleanName }].sort((a, b) =>
        a.date.localeCompare(b.date)
      );
    });
    setNewHolidayDate('');
    setNewHolidayName('');
  };

  const handleRemoveHoliday = (dateStr: string) => {
    setHolidays((prev) => prev.filter((h) => h.date !== dateStr));
  };

  const handleToggleNationalHolidayExclusion = (dateStr: string) => {
    if (calendarToday && dateStr < calendarToday) {
      return;
    }
    setError(null);
    setExcludedNationalHolidayDates((prev) =>
      prev.includes(dateStr)
        ? prev.filter((d) => d !== dateStr)
        : [...prev, dateStr].sort((a, b) => a.localeCompare(b))
    );
  };

  const baseCalendarYear = useMemo(() => {
    const parsed = Number.parseInt(calendarToday.slice(0, 4), 10);
    return Number.isInteger(parsed) ? parsed : new Date().getFullYear();
  }, [calendarToday]);

  const nationalHolidaysForYear = useMemo(
    () =>
      getIndonesianNationalHolidaysForYear(nationalCalendarYear, {
        includeCutiBersama,
      }),
    [nationalCalendarYear, includeCutiBersama]
  );

  const customHolidayDates = useMemo(
    () => new Set(holidays.map((h) => h.date)),
    [holidays]
  );

  const excludedHolidayDateSet = useMemo(
    () => new Set(excludedNationalHolidayDates),
    [excludedNationalHolidayDates]
  );

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePwError(null);
    if (newPassword !== confirmNewPassword) {
      setChangePwError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setChangingPassword(true);
    try {
      const res = await fetch('/api/admin/accounts/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      const json = (await res.json()) as ApiResponse<{ updated: boolean }>;
      if (!res.ok || !json.success) {
        setChangePwError(json.error ?? 'Gagal mengganti kata sandi.');
        return;
      }
      setChangePwOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setNotice('Kata sandi akun Admin Anda berhasil diperbarui.');
    } catch {
      setChangePwError('Gagal terhubung ke server.');
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl">
            Pengaturan
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500">
            Atur jam kerja, hari libur, lokasi kantor, pengingat, dan akun
            admin.
          </p>
        </div>

        <Button
          type="button"
          disabled={loading || saving || loadFailed}
          onClick={() => void saveSettings()}
          className="h-9 w-full rounded-lg bg-[#18181B] px-4 text-xs font-semibold text-white hover:bg-zinc-800 sm:w-auto"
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

      {/* 4-Tab Chunked Navigation (Konsisten Segmented Tabs) */}
      <SegmentedTabs<'general' | 'locations' | 'notifications' | 'accounts'>
        ariaLabel="Kategori pengaturan"
        fullWidth
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { value: 'general', label: 'Umum & Jadwal', icon: Clock },
          { value: 'locations', label: 'Lokasi Kantor', icon: MapPin },
          {
            value: 'notifications',
            label: 'Notifikasi & Keamanan',
            shortLabel: 'Notifikasi',
            icon: Bell,
          },
          { value: 'accounts', label: 'Akun Admin', icon: ShieldCheck },
        ]}
      />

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

      {!loadFailed && pushUnavailable && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Status daftar perangkat Web Push belum terbaca karena cutover SQL di
            Supabase belum difinalisasi. Pengaturan jadwal dan lokasi kantor
            tetap dapat dilihat dan disimpan seperti biasa.
          </span>
        </div>
      )}

      {isDirty && !loadFailed && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            Ada perubahan pengaturan yang belum disimpan.
          </div>
          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => void saveSettings()}
            className="h-7 bg-[#18181B] px-3 text-[11px] font-semibold text-white hover:bg-zinc-800"
          >
            {saving ? 'Menyimpan...' : 'Simpan Sekarang'}
          </Button>
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-zinc-200/90 bg-white p-12">
          <LoadingSpinner label="Memuat pengaturan..." />
        </div>
      ) : loadFailed ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-zinc-200/90 bg-white p-10 text-center">
          <p className="max-w-md text-xs leading-relaxed text-zinc-600">
            Pengaturan saat ini tidak dapat dimuat dari server. Formulir
            dinonaktifkan sementara agar konfigurasi yang sudah tersimpan tidak
            tertimpa secara tidak sengaja.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void loadSettings()}
            className="h-9 border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-900 hover:bg-zinc-50"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Muat Ulang Pengaturan
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
          {activeTab === 'general' && (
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
                  placeholder="Absensi Karyawan"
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
                  <Input
                    id="late-after"
                    type="time"
                    disabled={!enforceSchedule}
                    value={lateAfterTime}
                    onChange={(e) => setLateAfterTime(e.target.value)}
                    className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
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
                    className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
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
                    <Input
                      id="checkin-start"
                      type="time"
                      value={checkInStartTime}
                      onChange={(e) => setCheckInStartTime(e.target.value)}
                      className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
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
                      className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
                      required
                    />
                  </div>
                </div>
              )}
              </div>

              {/* Hari Libur & Tanggal Merah */}
              <div className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-5 lg:col-span-6">
                <div className="border-b border-zinc-100 pb-3">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-950">
                    <CalendarOff className="h-4 w-4 text-zinc-500" />
                    Hari Libur &amp; Tanggal Merah
                  </h2>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Pada tanggal libur, karyawan tetap bisa absen masuk/pulang
                    (misal lembur atau tugas lapangan), namun rekap otomatis
                    Telegram, pengingat Web Push, dan hitungan tidak hadir
                    bulanan otomatis libur. Kalender HR berlaku Senin–Jumat.
                    Tanggal yang telah berlalu terkunci.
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
                          className="border-zinc-200 bg-white text-[10px] font-medium text-zinc-600"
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
                            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              nationalCalendarYear === yr
                                ? 'bg-[#18181B] text-white'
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
                        const isPast = calendarToday
                          ? h.date < calendarToday
                          : false;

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
                                      ? 'text-zinc-400 line-through'
                                      : 'text-zinc-900'
                                  }`}
                                >
                                  {h.name}
                                </span>
                                {isCustomOverride ? (
                                  <Badge
                                    variant="outline"
                                    className="border-sky-200 bg-sky-50 text-[10px] font-medium text-sky-700"
                                  >
                                    Diatur Manual
                                  </Badge>
                                ) : isExcluded ? (
                                  <Badge
                                    variant="outline"
                                    className="border-amber-200 bg-amber-50 text-[10px] font-medium text-amber-800"
                                  >
                                    Tetap Masuk
                                  </Badge>
                                ) : h.kind === 'cuti_bersama' ? (
                                  <Badge
                                    variant="outline"
                                    className="border-zinc-200 bg-zinc-50 text-[10px] font-medium text-zinc-600"
                                  >
                                    Cuti Bersama
                                  </Badge>
                                ) : null}
                              </div>
                              <p className="text-[11px] text-zinc-500">
                                {formatDateId(`${h.date}T12:00:00Z`, 'UTC')}
                              </p>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isPast || isCustomOverride}
                              onClick={() =>
                                handleToggleNationalHolidayExclusion(h.date)
                              }
                              className="h-7 shrink-0 border-zinc-200 bg-white px-2.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                            >
                              {isExcluded ? 'Liburkan' : 'Tetap Masuk'}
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
                    <div className="space-y-1">
                      <Label
                        htmlFor="holiday-date"
                        className="text-[11px] font-medium text-zinc-600"
                      >
                        Tanggal
                      </Label>
                      <Input
                        id="holiday-date"
                        type="date"
                        min={calendarToday}
                        value={newHolidayDate}
                        onChange={(e) => setNewHolidayDate(e.target.value)}
                        className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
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
                            <p className="font-semibold text-zinc-900">
                              {h.name}
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              {formatDateId(`${h.date}T12:00:00Z`, 'UTC')}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveHoliday(h.date)}
                            disabled={h.date < calendarToday}
                            aria-label={`Hapus libur ${h.name}`}
                            className="rounded-md p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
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
          )}

          {activeTab === 'notifications' && (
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
                  Mode Cerdas Aktif: Pengingat pagi hanya dikirim ke HP yang
                  belum absen masuk, dan pengingat pulang hanya ke yang belum
                  pulang (serta otomatis berhenti saat tanggal merah).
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
                    <Input
                      id="push-morning"
                      type="time"
                      disabled={!webPushEnabled}
                      value={morningReminderTime}
                      onChange={(e) => setMorningReminderTime(e.target.value)}
                      className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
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
                      className="h-9 border-zinc-200 bg-white text-base sm:text-xs"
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

              <div className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-5 lg:col-span-6">
                <h2 className="border-b border-zinc-100 pb-3 text-sm font-semibold text-zinc-950">
                  Keamanan &amp; Penyimpanan
                </h2>

                <SettingToggleRow
                  label="Kunci 1 perangkat per orang per hari"
                  description="Mencegah titip absen dari HP yang sama dalam satu hari."
                  checked={enforceSingleDevicePerDay}
                  onCheckedChange={setEnforceSingleDevicePerDay}
                  checkedLabel="Aktif"
                  uncheckedLabel="Nonaktif"
                />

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
                      <SelectItem value="0">
                        Nonaktif (Simpan Selamanya)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}

          {/* 3. Lokasi Kantor (Geofencing) */}
          {activeTab === 'locations' && (
            <div className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-zinc-500" />
                <h2 className="text-sm font-semibold text-zinc-950">
                  Lokasi Kantor (Geofencing)
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-1.5 transition-colors hover:border-zinc-300 hover:bg-zinc-100/70 select-none">
                  <span
                    className={`text-xs font-medium ${
                      enforceGeofence ? 'text-zinc-900' : 'text-zinc-500'
                    }`}
                  >
                    {enforceGeofence ? 'Geofence Aktif' : 'Bebas Lokasi'}
                  </span>
                  <Switch
                    size="sm"
                    checked={enforceGeofence}
                    onCheckedChange={setEnforceGeofence}
                  />
                </label>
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
                      className="h-8 border-zinc-200 bg-white text-base font-semibold sm:text-xs"
                      required
                    />
                    <div className="flex shrink-0 items-center gap-1.5">
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 transition-colors hover:border-zinc-300 select-none">
                        <span
                          className={`text-[11px] font-medium ${
                            office.enabled ? 'text-zinc-900' : 'text-zinc-400'
                          }`}
                        >
                          {office.enabled ? 'Aktif' : 'Nonaktif'}
                        </span>
                        <Switch
                          size="sm"
                          checked={office.enabled}
                          onCheckedChange={(checked) =>
                            updateOffice(idx, { enabled: checked })
                          }
                        />
                      </label>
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

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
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
                        className="h-8 border-zinc-200 bg-white text-base tabular-nums sm:text-xs"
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
                        className="h-8 border-zinc-200 bg-white text-base tabular-nums sm:text-xs"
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
                        className="h-8 border-zinc-200 bg-white text-base tabular-nums sm:text-xs"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-[11px] text-zinc-500">
                        Tempel Link Google Maps / Koordinat
                      </Label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={locatingIdx === idx}
                          onClick={() => handleFillOfficeWithGps(idx)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-950 disabled:opacity-50"
                        >
                          {locatingIdx === idx ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Crosshair className="h-3 w-3" />
                          )}
                          Pakai GPS Saya
                        </button>
                        <a
                          href={`https://www.google.com/maps?q=${office.latitude},${office.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-950"
                        >
                          Maps
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </div>
                    </div>
                    <Input
                      type="text"
                      value={office.mapsUrl ?? ''}
                      onChange={(e) =>
                        handleOfficeMapsInputChange(
                          idx,
                          office.id,
                          e.target.value
                        )
                      }
                      placeholder="https://www.google.com/maps?q=... atau maps.app.goo.gl/..."
                      className="h-8 border-zinc-200 bg-white text-base sm:text-[11px]"
                    />
                    {resolvingIdx === idx ? (
                      <p className="inline-flex items-center gap-1 text-[10px] text-zinc-500">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Mengambil koordinat dari link Google Maps...
                      </p>
                    ) : resolveHintById[office.id] ? (
                      <p className="text-[10px] font-medium text-emerald-700">
                        {resolveHintById[office.id]}
                      </p>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-3 border-t border-zinc-100 pt-3">
              <div className="grid grid-cols-1 gap-2 rounded-lg bg-zinc-50 px-3 py-2.5 text-[11px] leading-relaxed text-zinc-600 sm:grid-cols-2">
                <p>
                  <strong className="text-zinc-900">Radius (m):</strong> Jarak
                  maksimal dari titik pin kantor tempat karyawan masih boleh
                  absen.
                </p>
                <p>
                  <strong className="text-zinc-900">
                    Batas Akurasi GPS Maksimal:
                  </strong>{' '}
                  Batas toleransi meleset sinyal GPS HP (bukan jarak ke kantor).
                  Jika sinyal lebih lemah dari angka ini, absen ditahan agar
                  lokasi tetap akurat. Isi <code>0</code> untuk menonaktifkan.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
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
                    className="h-8 w-24 border-zinc-200 bg-white text-base tabular-nums sm:text-xs"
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
          </div>
          )}

          {/* 4. Akun Pengelola (Admin) */}
          {activeTab === 'accounts' && (
            <div className="space-y-4 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-zinc-500" />
                  <h2 className="text-sm font-semibold text-zinc-950">
                    Akun Admin
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setChangePwError(null);
                      setChangePwOpen(true);
                    }}
                    className="h-8 text-xs"
                  >
                    <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                    Ubah Kata Sandi
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAddAdminOpen(true)}
                    className="h-8 text-xs"
                  >
                    <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                    Tambah Admin
                  </Button>
                </div>
              </div>

            {adminAccounts.length === 0 ? (
              <p className="text-xs text-zinc-500">
                Belum ada data akun admin yang dimuat.
              </p>
            ) : (
              <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200/80">
                {adminAccounts.map((acc) => (
                  <div
                    key={acc.userId}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-xs font-semibold text-zinc-950">
                          {acc.fullName}
                        </p>
                        {acc.isCurrentUser && (
                          <Badge className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-800 hover:bg-emerald-50">
                            Anda
                          </Badge>
                        )}
                      </div>
                      <p className="truncate text-[11px] text-zinc-500">
                        {acc.username
                          ? `username: ${acc.username} (${acc.email})`
                          : acc.email}
                      </p>
                    </div>

                    {!acc.isCurrentUser && adminAccounts.length > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setDeleteAdminTarget({
                            userId: acc.userId,
                            fullName: acc.fullName,
                          })
                        }
                        className="h-8 border-zinc-200 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                        Hapus
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
            </div>
          )}
        </form>
      )}

      <QuickAddAccountModal
        open={addAdminOpen}
        onOpenChange={setAddAdminOpen}
        defaultTab="admin"
        onSaved={(message) => {
          setNotice(message);
          void loadAdminAccounts();
        }}
      />

      <Dialog
        open={Boolean(deleteAdminTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingAdmin) setDeleteAdminTarget(null);
        }}
      >
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-zinc-950">Hapus Akun Admin?</DialogTitle>
            <DialogDescription className="text-zinc-500">
              Akun <strong>{deleteAdminTarget?.fullName}</strong> tidak akan
              bisa login ke dashboard admin lagi.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deletingAdmin}
              onClick={() => setDeleteAdminTarget(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deletingAdmin}
              onClick={() => void handleDeleteAdminAccount()}
            >
              {deletingAdmin ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Menghapus...
                </>
              ) : (
                'Ya, Hapus'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(pendingNavHref)}
        onOpenChange={(open) => {
          if (!open && !saving) setPendingNavHref(null);
        }}
      >
        <DialogContent className="border-zinc-200 bg-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-zinc-950">
              Simpan Perubahan Pengaturan?
            </DialogTitle>
            <DialogDescription className="text-zinc-500">
              Anda memiliki perubahan yang belum disimpan. Apakah Anda ingin
              menyimpannya sebelum berpindah halaman?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setPendingNavHref(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => {
                const href = pendingNavHref;
                if (!href) return;
                bypassNavGuardRef.current = true;
                setPendingNavHref(null);
                router.push(href);
              }}
              className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
            >
              Jangan Simpan
            </Button>
              <Button
                type="button"
                disabled={saving}
                onClick={() => {
                  void (async () => {
                    const href = pendingNavHref;
                    if (!href) return;
                    const ok = await saveSettings();
                    if (ok) {
                      bypassNavGuardRef.current = true;
                      setPendingNavHref(null);
                      router.push(href);
                    }
                  })();
                }}
                className="bg-[#18181B] text-white hover:bg-zinc-800"
              >
                {saving ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <Save className="mr-1.5 h-4 w-4" />
                    Simpan &amp; Pindah
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog
          open={changePwOpen}
          onOpenChange={(open) => {
            if (!open && !changingPassword) setChangePwOpen(false);
          }}
        >
          <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
            <form onSubmit={(e) => void handleChangeOwnPassword(e)}>
              <DialogHeader>
                <DialogTitle className="text-zinc-950">
                  Ubah Kata Sandi Admin
                </DialogTitle>
                <DialogDescription className="text-zinc-500">
                  Perbarui kata sandi akun Admin yang sedang Anda gunakan.
                </DialogDescription>
              </DialogHeader>
              <div className="my-4 space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pw-current" className="text-xs">
                    Kata Sandi Saat Ini
                  </Label>
                  <Input
                    id="pw-current"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pw-new" className="text-xs">
                    Kata Sandi Baru (min. 8 karakter)
                  </Label>
                  <Input
                    id="pw-new"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pw-confirm" className="text-xs">
                    Konfirmasi Kata Sandi Baru
                  </Label>
                  <Input
                    id="pw-confirm"
                    type="password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                  />
                </div>
                {changePwError && (
                  <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-900">
                    {changePwError}
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={changingPassword}
                  onClick={() => setChangePwOpen(false)}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  disabled={changingPassword}
                  className="bg-[#18181B] text-white hover:bg-zinc-800"
                >
                  {changingPassword ? (
                    <>
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      Menyimpan...
                    </>
                  ) : (
                    'Simpan Kata Sandi'
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    );
  }
