'use client';

import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { formatDateId, getTimezoneShortLabel } from '@/lib/date/timeHelper';

interface LiveClockProps {
  serverNowIso: string | null;
  timezone: string;
}

export function LiveClock({ serverNowIso, timezone }: LiveClockProps) {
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

  if (!now) {
    return (
      <div className="flex flex-col items-end text-right">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold tabular-nums text-indigo-900 ring-1 ring-indigo-200/70">
          <Clock className="h-3.5 w-3.5 text-indigo-600" />
          <span>--:--:-- {tzLabel}</span>
        </div>
        <p className="mt-1 text-xs text-slate-400">Memuat waktu...</p>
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
      <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold tabular-nums text-indigo-900 ring-1 ring-indigo-200/70">
        <Clock className="h-3.5 w-3.5 text-indigo-600" />
        <span>
          {timeFormatted} {tzLabel}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-500">{dateFormatted}</p>
    </div>
  );
}
