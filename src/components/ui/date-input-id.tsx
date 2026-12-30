'use client';

import { useId } from 'react';
import { Calendar, X } from 'lucide-react';
import { cn } from 'cn';

interface DateInputIdProps {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  required?: boolean;
  clearable?: boolean;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  placeholder?: string;
  className?: string;
}

function formatIsoToIdDisplay(isoDate: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Input tanggal dengan tampilan konsisten format Indonesia dd/mm/yyyy.
 */
export function DateInputId({
  id,
  value,
  onChange,
  min,
  max,
  disabled = false,
  required = false,
  clearable = false,
  ariaLabel = 'Pilih tanggal (dd/mm/yyyy)',
  ariaDescribedBy,
  placeholder = 'dd/mm/yyyy',
  className,
}: DateInputIdProps) {
  const fallbackId = useId();
  const inputId = id ?? fallbackId;
  const formatted = formatIsoToIdDisplay(value);

  return (
    <div
      className={cn(
        'relative flex min-h-9 w-full items-center rounded-lg border border-zinc-200 bg-white px-2.5 text-zinc-950 transition-colors focus-within:border-zinc-400 focus-within:ring-2 focus-within:ring-zinc-900/10',
        disabled && 'cursor-not-allowed bg-zinc-50 text-zinc-500 opacity-70',
        className
      )}
    >
      <Calendar className="pointer-events-none mr-2 h-3.5 w-3.5 shrink-0 text-zinc-500" />
      <span
        className={cn(
          'pointer-events-none flex-1 truncate text-base tabular-nums sm:text-xs',
          formatted ? 'font-medium text-zinc-950' : 'text-zinc-500'
        )}
      >
        {formatted ?? placeholder}
      </span>
      <input
        id={inputId}
        type="date"
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        required={required}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker?.();
          } catch {
            // Abaikan jika browser memblokir showPicker
          }
        }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 outline-none disabled:cursor-not-allowed"
      />
      {clearable && Boolean(value) && !disabled && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Hapus tanggal"
          className="relative z-10 ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
