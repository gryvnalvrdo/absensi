'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Bell,
  Clock,
  Loader2,
  MapPin,
  RefreshCw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { SegmentedTabs } from '@/components/ui/segmented-tabs';
import { useToast } from '@/components/ui/toast';
import { QuickAddAccountModal } from '@/features/admin/components/QuickAddAccountModal';
import { SettingsAccountsTab } from '@/features/admin/components/settings/SettingsAccountsTab';
import { SettingsDialogs } from '@/features/admin/components/settings/SettingsDialogs';
import { SettingsGeneralTab } from '@/features/admin/components/settings/SettingsGeneralTab';
import { SettingsLocationsTab } from '@/features/admin/components/settings/SettingsLocationsTab';
import { SettingsNotificationsTab } from '@/features/admin/components/settings/SettingsNotificationsTab';
import { getIndonesianNationalHolidaysForYear } from '@/lib/attendance/nationalHolidays';
import type {
  AttendancePolicyConfig,
  OfficeHoliday,
  OfficeLocation,
} from '@/lib/attendance/policyConfig';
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
  photoRetentionDays: number;
}): string {
  return JSON.stringify(params);
}

export function SettingsManagerClient() {
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingPush, setTestingPush] = useState<'morning' | 'evening' | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [pushUnavailable, setPushUnavailable] = useState(false);

  const [companyName, setCompanyName] = useState('Absensi GMM');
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
  const [policyUpdatedAt, setPolicyUpdatedAt] = useState('');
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

  const [photoRetentionDays, setPhotoRetentionDays] = useState(90);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncTabFromLocation = () => {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (
        tabParam === 'general' ||
        tabParam === 'locations' ||
        tabParam === 'notifications' ||
        tabParam === 'accounts'
      ) {
        setActiveTab(tabParam);
      } else if (window.location.hash === '#hari-libur') {
        setActiveTab('general');
      }
    };
    const timer = window.setTimeout(syncTabFromLocation, 0);
    window.addEventListener('popstate', syncTabFromLocation);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('popstate', syncTabFromLocation);
    };
  }, []);

  useEffect(() => {
    if (loading || activeTab !== 'general') return;
    if (typeof window === 'undefined' || window.location.hash !== '#hari-libur') {
      return;
    }
    const timer = window.setTimeout(() => {
      document.getElementById('hari-libur')?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [loading, activeTab]);

  const handleTabChange = (
    nextTab: 'general' | 'locations' | 'notifications' | 'accounts'
  ) => {
    setActiveTab(nextTab);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', nextTab);
    if (nextTab !== 'general') {
      url.hash = '';
    }
    window.history.pushState(null, '', `${url.pathname}${url.search}${url.hash}`);
  };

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
    setPhotoRetentionDays(p.photoRetentionDays);
    setPolicyUpdatedAt(p.updatedAt ?? '');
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
        photoRetentionDays,
      }),
    [
      checkInEndTime,
      checkInStartTime,
      checkOutStartTime,
      companyName,
      enforceGeofence,
      enforceSchedule,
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
          photoRetentionDays,
          expectedUpdatedAt: policyUpdatedAt || undefined,
        }),
      });
      const json = (await res.json()) as ApiResponse<{
        policy: AttendancePolicyConfig;
      }>;
      if (!res.ok || !json.success || !json.data) {
        const msg = json.error ?? 'Gagal menyimpan pengaturan.';
        setError(msg);
        toast.error(msg);
        if (res.status === 409) {
          void loadSettings();
        }
        return false;
      }
      applyPolicy(json.data.policy);
      toast.success('Pengaturan berhasil disimpan.');
      return true;
    } catch {
      toast.error('Gagal terhubung ke server.');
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
        toast.error(json.error ?? 'Gagal mengirim tes notifikasi.');
        return;
      }
      toast.success(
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
        toast.success(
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
      toast.success(`Akun Admin "${deleteAdminTarget.fullName}" berhasil dihapus.`);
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
      const json = (await res.json()) as ApiResponse<{
        updated: boolean;
        otherSessionsRevoked?: boolean;
      }>;
      if (!res.ok || !json.success) {
        setChangePwError(json.error ?? 'Gagal mengganti kata sandi.');
        return;
      }
      setChangePwOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      const msg = json.data?.otherSessionsRevoked
        ? 'Kata sandi diperbarui dan sesi di perangkat lain telah dicabut.'
        : 'Kata sandi akun Admin Anda berhasil diperbarui.';
      toast.success(msg);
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
          <p className="mt-0.5 text-xs text-zinc-600">
            Atur jam kerja, hari libur, lokasi kantor, pengingat, dan akun
            admin.
          </p>
        </div>

        {activeTab !== 'accounts' && (
          <Button
            type="button"
            disabled={loading || saving || loadFailed}
            onClick={() => void saveSettings()}
            className="h-9 w-full rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-zinc-800 sm:w-auto"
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
        )}
      </div>

      {/* 4-Tab Chunked Navigation (Konsisten Segmented Tabs) */}
      <SegmentedTabs<'general' | 'locations' | 'notifications' | 'accounts'>
        ariaLabel="Kategori pengaturan"
        fullWidth
        value={activeTab}
        onChange={handleTabChange}
        items={[
          { value: 'general', label: 'Umum & Jadwal', icon: Clock },
          { value: 'locations', label: 'Lokasi Kantor', icon: MapPin },
          {
            value: 'notifications',
            label: 'Notifikasi & Penyimpanan',
            shortLabel: 'Notif & Foto',
            icon: Bell,
          },
          {
            value: 'accounts',
            label: 'Akun & Keamanan',
            shortLabel: 'Akun & Sandi',
            icon: ShieldCheck,
          },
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
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Status daftar perangkat Web Push belum terbaca karena cutover SQL di
            Supabase belum difinalisasi. Pengaturan jadwal dan lokasi kantor
            tetap dapat dilihat dan disimpan seperti biasa.
          </span>
        </div>
      )}

      {isDirty && !loadFailed && activeTab !== 'accounts' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            Ada perubahan pengaturan yang belum disimpan.
          </div>
          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => void saveSettings()}
            className="h-8 bg-primary px-3 text-xs font-semibold text-white hover:bg-zinc-800"
          >
            {saving ? 'Menyimpan...' : 'Simpan Sekarang'}
          </Button>
        </div>
      )}

      {loading ? (
        <CardListSkeleton cards={4} />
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
            <SettingsGeneralTab
              companyName={companyName}
              setCompanyName={setCompanyName}
              enforceSchedule={enforceSchedule}
              setEnforceSchedule={setEnforceSchedule}
              lateAfterTime={lateAfterTime}
              setLateAfterTime={setLateAfterTime}
              checkOutStartTime={checkOutStartTime}
              setCheckOutStartTime={setCheckOutStartTime}
              lockCheckOutBeforeStart={lockCheckOutBeforeStart}
              setLockCheckOutBeforeStart={setLockCheckOutBeforeStart}
              lockCheckInWindow={lockCheckInWindow}
              setLockCheckInWindow={setLockCheckInWindow}
              checkInStartTime={checkInStartTime}
              setCheckInStartTime={setCheckInStartTime}
              checkInEndTime={checkInEndTime}
              setCheckInEndTime={setCheckInEndTime}
              useNationalHolidays={useNationalHolidays}
              setUseNationalHolidays={setUseNationalHolidays}
              includeCutiBersama={includeCutiBersama}
              setIncludeCutiBersama={setIncludeCutiBersama}
              nationalCalendarYear={nationalCalendarYear}
              setNationalCalendarYear={setNationalCalendarYear}
              baseCalendarYear={baseCalendarYear}
              nationalHolidaysForYear={nationalHolidaysForYear}
              customHolidayDates={customHolidayDates}
              excludedHolidayDateSet={excludedHolidayDateSet}
              calendarToday={calendarToday}
              handleToggleNationalHolidayExclusion={
                handleToggleNationalHolidayExclusion
              }
              newHolidayDate={newHolidayDate}
              setNewHolidayDate={setNewHolidayDate}
              newHolidayName={newHolidayName}
              setNewHolidayName={setNewHolidayName}
              handleAddHoliday={handleAddHoliday}
              holidays={holidays}
              handleRemoveHoliday={handleRemoveHoliday}
            />
          )}

          {activeTab === 'notifications' && (
            <SettingsNotificationsTab
              subscriberCount={subscriberCount}
              webPushEnabled={webPushEnabled}
              setWebPushEnabled={setWebPushEnabled}
              morningReminderTime={morningReminderTime}
              setMorningReminderTime={setMorningReminderTime}
              eveningReminderTime={eveningReminderTime}
              setEveningReminderTime={setEveningReminderTime}
              testingPush={testingPush}
              handleTestPush={handleTestPush}
              photoRetentionDays={photoRetentionDays}
              setPhotoRetentionDays={setPhotoRetentionDays}
            />
          )}

          {activeTab === 'locations' && (
            <SettingsLocationsTab
              enforceGeofence={enforceGeofence}
              setEnforceGeofence={setEnforceGeofence}
              addOffice={addOffice}
              officeLocations={officeLocations}
              updateOffice={updateOffice}
              removeOffice={removeOffice}
              locatingIdx={locatingIdx}
              handleFillOfficeWithGps={handleFillOfficeWithGps}
              handleOfficeMapsInputChange={handleOfficeMapsInputChange}
              resolvingIdx={resolvingIdx}
              resolveHintById={resolveHintById}
              maxGpsAccuracyMeters={maxGpsAccuracyMeters}
              setMaxGpsAccuracyMeters={setMaxGpsAccuracyMeters}
            />
          )}

          {activeTab === 'accounts' && (
            <SettingsAccountsTab
              adminAccounts={adminAccounts}
              onOpenChangePassword={() => {
                setChangePwError(null);
                setChangePwOpen(true);
              }}
              onOpenAddAdmin={() => setAddAdminOpen(true)}
              onRequestDeleteAdmin={setDeleteAdminTarget}
            />
          )}
        </form>
      )}

      <QuickAddAccountModal
        open={addAdminOpen}
        onOpenChange={setAddAdminOpen}
        defaultTab="admin"
        onSaved={(message) => {
          toast.success(message);
          void loadAdminAccounts();
        }}
      />

      <SettingsDialogs
        deleteAdminTarget={deleteAdminTarget}
        deletingAdmin={deletingAdmin}
        onCancelDeleteAdmin={() => setDeleteAdminTarget(null)}
        onConfirmDeleteAdmin={handleDeleteAdminAccount}
        pendingNavHref={pendingNavHref}
        saving={saving}
        onCancelPendingNav={() => setPendingNavHref(null)}
        onDiscardPendingNav={() => {
          const href = pendingNavHref;
          if (!href) return;
          bypassNavGuardRef.current = true;
          setPendingNavHref(null);
          router.push(href);
        }}
        onSaveAndContinueNav={async () => {
          const href = pendingNavHref;
          if (!href) return;
          const ok = await saveSettings();
          if (ok) {
            bypassNavGuardRef.current = true;
            setPendingNavHref(null);
            router.push(href);
          }
        }}
        changePwOpen={changePwOpen}
        changingPassword={changingPassword}
        onCloseChangePw={() => setChangePwOpen(false)}
        currentPassword={currentPassword}
        setCurrentPassword={setCurrentPassword}
        newPassword={newPassword}
        setNewPassword={setNewPassword}
        confirmNewPassword={confirmNewPassword}
        setConfirmNewPassword={setConfirmNewPassword}
        changePwError={changePwError}
        onSubmitChangePassword={handleChangeOwnPassword}
      />

      {isDirty && !loadFailed && activeTab !== 'accounts' && (
        <div className="sticky bottom-16 z-20 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/95 px-3.5 py-2.5 shadow-lg backdrop-blur sm:hidden">
          <span className="text-xs font-medium text-amber-950">
            Ada perubahan belum disimpan
          </span>
          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => void saveSettings()}
            className="h-9 bg-primary px-3.5 text-xs font-semibold text-white hover:bg-zinc-800"
          >
            {saving ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </div>
      )}
    </div>
  );
}
