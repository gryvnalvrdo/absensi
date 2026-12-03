'use client';

import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { formatDateId, getTimezoneShortLabel } from '@/lib/date/timeHelper';

interface LiveClockProps {
  serverNowIso: string | null;
  timezone: string;
  variant?: 'pill' | 'hero';
}

export function LiveClock({
  serverNowIso,
  timezone,
  variant = 'pill',
}: LiveClockProps) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const serverMs = serverNowIso ? new Date(serverNowIso).getTime() : NaN;
    const offsetMs = Number.isFinite(serverMs) ? serverMs - Date.now() : 0;

    const update = () => {
      setNow(new Date(Date.now() + offsetMs));
    };

    const initialTimer = window.setTimeout(update, 0);
    const interval = window.setInterval(update, 1000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [serverNowIso]);

  const tzLabel = getTimezoneShortLabel(timezone);

  if (variant === 'hero') {
    if (!now) {
      return (
        <div className="text-center">
          <p className="text-3xl font-bold tracking-tight tabular-nums text-stone-100 sm:text-4xl">
            --:--:--{' '}
            <span className="text-sm font-medium text-stone-400">{tzLabel}</span>
          </p>
          <p className="mt-1 text-xs text-stone-400">Memuat waktu server...</p>
        </div>
      );
    }

    const timeFormatted = new Intl.DateTimeFormat('id-ID', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .format(now)
      .replaceAll('.', ':');

    const dateFormatted = formatDateId(now, timezone);

    return (
      <div className="text-center">
        <p className="text-3xl font-bold tracking-tight tabular-nums text-stone-100 sm:text-4xl">
          {timeFormatted}{' '}
          <span className="text-sm font-medium text-stone-400">{tzLabel}</span>
        </p>
        <p className="mt-1 text-xs text-stone-300 sm:text-sm">{dateFormatted}</p>
      </div>
    );
  }

  if (!now) {
    return (
      <div className="flex flex-col items-end text-right">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D5] bg-stone-100 px-3 py-1 text-sm font-semibold tabular-nums text-stone-900">
          <Clock className="h-3.5 w-3.5 text-stone-600" />
          <span>--:--:-- {tzLabel}</span>
        </div>
        <p className="mt-1 text-xs text-stone-400">Memuat waktu...</p>
      </div>
    );
  }

  const timeFormatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .format(now)
    .replaceAll('.', ':');

  const dateFormatted = formatDateId(now, timezone);

  return (
    <div className="flex flex-col items-end text-right">
      <div className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D5] bg-stone-100 px-3 py-1 text-sm font-semibold tabular-nums text-stone-900">
        <Clock className="h-3.5 w-3.5 text-stone-600" />
        <span>
          {timeFormatted} {tzLabel}
        </span>
      </div>
      <p className="mt-1 text-xs text-stone-500">{dateFormatted}</p>
    </div>
  );
}
