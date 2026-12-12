import type {
  AttendancePolicyConfig,
  OfficeHoliday,
} from '@/lib/attendance/policyConfig';

export type NationalHolidayKind = 'national' | 'cuti_bersama';

export interface NationalHolidayEntry {
  date: string;
  name: string;
  kind: NationalHolidayKind;
}

export interface ResolvedHoliday extends OfficeHoliday {
  source: 'custom' | 'national' | 'cuti_bersama';
}

export type HolidayPolicyInput = Pick<
  AttendancePolicyConfig,
  | 'holidays'
  | 'useNationalHolidays'
  | 'includeCutiBersama'
  | 'excludedNationalHolidayDates'
>;

const SKB_HOLIDAYS_BY_YEAR: Readonly<
  Record<number, readonly NationalHolidayEntry[]>
> = {
  2026: [
    { date: '2026-01-01', name: 'Tahun Baru 2026 Masehi', kind: 'national' },
    {
      date: '2026-01-16',
      name: 'Isra Mikraj Nabi Muhammad SAW',
      kind: 'national',
    },
    {
      date: '2026-02-16',
      name: 'Cuti Bersama Tahun Baru Imlek',
      kind: 'cuti_bersama',
    },
    {
      date: '2026-02-17',
      name: 'Tahun Baru Imlek 2577 Kongzili',
      kind: 'national',
    },
    {
      date: '2026-03-18',
      name: 'Cuti Bersama Hari Suci Nyepi',
      kind: 'cuti_bersama',
    },
    {
      date: '2026-03-19',
      name: 'Hari Suci Nyepi (Tahun Baru Saka 1948)',
      kind: 'national',
    },
    {
      date: '2026-03-20',
      name: 'Cuti Bersama Hari Raya Idulfitri',
      kind: 'cuti_bersama',
    },
    {
      date: '2026-03-21',
      name: 'Hari Raya Idulfitri 1447 H',
      kind: 'national',
    },
    {
      date: '2026-03-22',
      name: 'Hari Raya Idulfitri 1447 H',
      kind: 'national',
    },
    {
      date: '2026-03-23',
      name: 'Cuti Bersama Hari Raya Idulfitri',
      kind: 'cuti_bersama',
    },
    {
      date: '2026-03-24',
      name: 'Cuti Bersama Hari Raya Idulfitri',
      kind: 'cuti_bersama',
    },
    { date: '2026-04-03', name: 'Wafat Yesus Kristus', kind: 'national' },
    {
      date: '2026-04-05',
      name: 'Kebangkitan Yesus Kristus (Paskah)',
      kind: 'national',
    },
    { date: '2026-05-01', name: 'Hari Buruh Internasional', kind: 'national' },
    { date: '2026-05-14', name: 'Kenaikan Yesus Kristus', kind: 'national' },
    {
      date: '2026-05-15',
      name: 'Cuti Bersama Kenaikan Yesus Kristus',
      kind: 'cuti_bersama',
    },
    {
      date: '2026-05-27',
      name: 'Hari Raya Iduladha 1447 H',
      kind: 'national',
    },
    {
      date: '2026-05-28',
      name: 'Cuti Bersama Hari Raya Iduladha',
      kind: 'cuti_bersama',
    },
    {
      date: '2026-05-31',
      name: 'Hari Raya Waisak 2570 BE',
      kind: 'national',
    },
    { date: '2026-06-01', name: 'Hari Lahir Pancasila', kind: 'national' },
    {
      date: '2026-06-16',
      name: '1 Muharam Tahun Baru Islam 1448 H',
      kind: 'national',
    },
    { date: '2026-08-17', name: 'Hari Kemerdekaan RI', kind: 'national' },
    {
      date: '2026-08-25',
      name: 'Maulid Nabi Muhammad SAW',
      kind: 'national',
    },
    {
      date: '2026-12-24',
      name: 'Cuti Bersama Hari Raya Natal',
      kind: 'cuti_bersama',
    },
    { date: '2026-12-25', name: 'Hari Raya Natal', kind: 'national' },
  ],
  2027: [
    { date: '2027-01-01', name: 'Tahun Baru 2027 Masehi', kind: 'national' },
    {
      date: '2027-01-05',
      name: 'Isra Mikraj Nabi Muhammad SAW 1448 H',
      kind: 'national',
    },
    {
      date: '2027-02-05',
      name: 'Cuti Bersama Tahun Baru Imlek',
      kind: 'cuti_bersama',
    },
    {
      date: '2027-02-06',
      name: 'Tahun Baru Imlek 2578 Kongzili',
      kind: 'national',
    },
    {
      date: '2027-03-08',
      name: 'Hari Suci Nyepi (Tahun Baru Saka 1949)',
      kind: 'national',
    },
    {
      date: '2027-03-09',
      name: 'Cuti Bersama Hari Raya Idulfitri',
      kind: 'cuti_bersama',
    },
    {
      date: '2027-03-10',
      name: 'Hari Raya Idulfitri 1448 H',
      kind: 'national',
    },
    {
      date: '2027-03-11',
      name: 'Hari Raya Idulfitri 1448 H',
      kind: 'national',
    },
    {
      date: '2027-03-12',
      name: 'Cuti Bersama Hari Raya Idulfitri',
      kind: 'cuti_bersama',
    },
    {
      date: '2027-03-15',
      name: 'Cuti Bersama Hari Raya Idulfitri',
      kind: 'cuti_bersama',
    },
    {
      date: '2027-03-25',
      name: 'Cuti Bersama Wafat Yesus Kristus',
      kind: 'cuti_bersama',
    },
    { date: '2027-03-26', name: 'Wafat Yesus Kristus', kind: 'national' },
    {
      date: '2027-03-28',
      name: 'Kebangkitan Yesus Kristus (Paskah)',
      kind: 'national',
    },
    { date: '2027-05-01', name: 'Hari Buruh Internasional', kind: 'national' },
    { date: '2027-05-06', name: 'Kenaikan Yesus Kristus', kind: 'national' },
    {
      date: '2027-05-17',
      name: 'Hari Raya Iduladha 1448 H',
      kind: 'national',
    },
    {
      date: '2027-05-18',
      name: 'Cuti Bersama Hari Raya Iduladha',
      kind: 'cuti_bersama',
    },
    {
      date: '2027-05-19',
      name: 'Cuti Bersama Hari Raya Waisak',
      kind: 'cuti_bersama',
    },
    {
      date: '2027-05-20',
      name: 'Hari Raya Waisak 2571 BE',
      kind: 'national',
    },
    { date: '2027-06-01', name: 'Hari Lahir Pancasila', kind: 'national' },
    {
      date: '2027-06-06',
      name: '1 Muharam Tahun Baru Islam 1449 H',
      kind: 'national',
    },
    {
      date: '2027-08-15',
      name: 'Maulid Nabi Muhammad SAW 1449 H',
      kind: 'national',
    },
    { date: '2027-08-17', name: 'Hari Kemerdekaan RI', kind: 'national' },
    {
      date: '2027-12-24',
      name: 'Cuti Bersama Hari Raya Natal',
      kind: 'cuti_bersama',
    },
    { date: '2027-12-25', name: 'Hari Raya Natal', kind: 'national' },
    {
      date: '2027-12-26',
      name: 'Isra Mikraj Nabi Muhammad SAW 1449 H',
      kind: 'national',
    },
  ],
};

function computeGregorianEasterUtc(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function addUtcDaysIso(baseUtc: Date, days: number): string {
  const dt = new Date(baseUtc.getTime());
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function buildFallbackNationalHolidays(year: number): NationalHolidayEntry[] {
  const easter = computeGregorianEasterUtc(year);
  const entries: NationalHolidayEntry[] = [
    { date: `${year}-01-01`, name: `Tahun Baru ${year} Masehi`, kind: 'national' },
    {
      date: addUtcDaysIso(easter, -2),
      name: 'Wafat Yesus Kristus',
      kind: 'national',
    },
    {
      date: easter.toISOString().slice(0, 10),
      name: 'Kebangkitan Yesus Kristus (Paskah)',
      kind: 'national',
    },
    { date: `${year}-05-01`, name: 'Hari Buruh Internasional', kind: 'national' },
    {
      date: addUtcDaysIso(easter, 39),
      name: 'Kenaikan Yesus Kristus',
      kind: 'national',
    },
    { date: `${year}-06-01`, name: 'Hari Lahir Pancasila', kind: 'national' },
    { date: `${year}-08-17`, name: 'Hari Kemerdekaan RI', kind: 'national' },
    { date: `${year}-12-25`, name: 'Hari Raya Natal', kind: 'national' },
  ];
  return entries.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Mengecek apakah tahun tertentu memiliki jadwal resmi lengkap SKB 3 Menteri.
 */
export function hasFullSkbCalendarForYear(year: number): boolean {
  return Object.prototype.hasOwnProperty.call(SKB_HOLIDAYS_BY_YEAR, year);
}

/**
 * Mengembalikan daftar hari libur nasional (dan opsional cuti bersama) Indonesia untuk satu tahun.
 */
export function getIndonesianNationalHolidaysForYear(
  year: number,
  options?: { includeCutiBersama?: boolean }
): NationalHolidayEntry[] {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return [];
  }
  const includeCuti = options?.includeCutiBersama ?? false;
  const raw = SKB_HOLIDAYS_BY_YEAR[year] ?? buildFallbackNationalHolidays(year);
  return raw
    .filter((item) => includeCuti || item.kind === 'national')
    .map((item) => ({ ...item }));
}

/**
 * Menggabungkan kalender libur nasional dengan pengecualian per tanggal dan libur khusus kantor.
 */
export function resolveEffectiveHolidaysForYear(
  year: number,
  policy: HolidayPolicyInput
): ResolvedHoliday[] {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return [];
  }

  const byDate = new Map<string, ResolvedHoliday>();
  const excluded = new Set(policy.excludedNationalHolidayDates);

  if (policy.useNationalHolidays) {
    const builtIn = getIndonesianNationalHolidaysForYear(year, {
      includeCutiBersama: policy.includeCutiBersama,
    });
    for (const item of builtIn) {
      if (excluded.has(item.date)) continue;
      byDate.set(item.date, {
        date: item.date,
        name: item.name,
        source: item.kind,
      });
    }
  }

  const yearPrefix = `${year}-`;
  for (const custom of policy.holidays) {
    if (!custom.date.startsWith(yearPrefix)) continue;
    byDate.set(custom.date, {
      date: custom.date,
      name: custom.name,
      source: 'custom',
    });
  }

  return Array.from(byDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );
}

/**
 * Mengembalikan daftar hari libur efektif untuk bulan tertentu (`YYYY-MM`).
 */
export function resolveEffectiveHolidaysForMonth(
  month: string,
  policy: HolidayPolicyInput
): ResolvedHoliday[] {
  const match = month.trim().match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (!match) return [];
  const year = Number.parseInt(match[1]!, 10);
  const monthPrefix = `${match[1]}-${match[2]}-`;
  return resolveEffectiveHolidaysForYear(year, policy).filter((item) =>
    item.date.startsWith(monthPrefix)
  );
}

/**
 * Mencari hari libur efektif pada tanggal tertentu (`YYYY-MM-DD`).
 */
export function findEffectiveHolidayOnDate(
  dateStr: string,
  policy: HolidayPolicyInput
): ResolvedHoliday | null {
  const clean = dateStr.trim();
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number.parseInt(match[1]!, 10);
  return (
    resolveEffectiveHolidaysForYear(year, policy).find(
      (item) => item.date === clean
    ) ?? null
  );
}
