'use client';

import { useId } from 'react';
import { Clock } from 'lucide-react';
import { cn } from 'cn';

interface TimeInput24hProps {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  tzLabel?: string;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  className?: string;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) =>
  String(i).padStart(2, '0')
);

function parseHourMinute(value: string): [string, string] {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(value.trim());
  if (!match) return ['08', '30'];
  return [match[1] ?? '08', match[2] ?? '30'];
}

/**
 * Pemilih waktu 24 jam (HH:MM) konsisten lintas browser tanpa format AM/PM OS.
 */
export function TimeInput24h({
  id,
  value,
  onChange,
  tzLabel,
  disabled = false,
  ariaLabel = 'Pilih jam dan menit',
  className,
}: TimeInput24hProps) {
  const fallbackId = useId();
  const groupId = id ?? fallbackId;
  const [hour, minute] = parseHourMinute(value);

  return (
    <div
      id={groupId}
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'flex min-h-9 w-full items-center justify-between gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-zinc-950 transition-colors focus-within:border-zinc-400 focus-within:ring-2 focus-within:ring-zinc-900/10',
        disabled && 'cursor-not-allowed bg-zinc-50 text-zinc-500 opacity-70',
        className
      )}
    >
      <div className="flex items-center gap-1">
        <Clock className="mr-1 h-3.5 w-3.5 shrink-0 text-zinc-500" />
        <select
          aria-label="Jam (24 jam)"
          disabled={disabled}
          value={hour}
          onChange={(e) => onChange(`${e.target.value}:${minute}`)}
          className="min-h-8 cursor-pointer bg-transparent py-1 pr-0.5 text-base font-semibold tabular-nums outline-none disabled:cursor-not-allowed sm:text-xs"
        >
          {HOURS.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
        <span className="text-xs font-bold text-zinc-600">:</span>
        <select
          aria-label="Menit"
          disabled={disabled}
          value={minute}
          onChange={(e) => onChange(`${hour}:${e.target.value}`)}
          className="min-h-8 cursor-pointer bg-transparent py-1 pl-0.5 text-base font-semibold tabular-nums outline-none disabled:cursor-not-allowed sm:text-xs"
        >
          {MINUTES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {tzLabel && (
        <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-xs font-semibold text-zinc-700">
          {tzLabel}
        </span>
      )}
    </div>
  );
}
