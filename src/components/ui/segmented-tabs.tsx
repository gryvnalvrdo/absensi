'use client';

import type { ComponentType } from 'react';
import { cn } from 'cn';

export interface SegmentedTabItem<T extends string> {
  value: T;
  label: string;
  shortLabel?: string;
  count?: number;
  icon?: ComponentType<{ className?: string }>;
  mobileSpanFull?: boolean;
}

interface SegmentedTabsProps<T extends string> {
  items: ReadonlyArray<SegmentedTabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  fullWidth?: boolean;
  size?: 'default' | 'sm';
  ariaLabel?: string;
  className?: string;
}

/**
 * Bilah tab tersegmentasi konsisten untuk navigasi sub-tampilan dan filter status.
 * Bebas scrollbar horizontal pada seluler dan simetris penuh pada desktop.
 */
export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  fullWidth = true,
  size = 'default',
  ariaLabel,
  className,
}: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'gap-1 rounded-[10px] border border-zinc-200/80 bg-zinc-100/90 p-1',
        fullWidth
          ? 'grid w-full grid-cols-2 sm:grid-flow-col sm:auto-cols-fr'
          : 'inline-grid w-fit grid-flow-col auto-cols-fr',
        className
      )}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              'inline-flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-2.5 text-xs whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15',
              fullWidth && item.mobileSpanFull && 'col-span-2 sm:col-span-1',
              size === 'sm' ? 'min-h-7 px-2.5 py-1' : 'min-h-9 px-3 py-1.5',
              active
                ? 'bg-white font-semibold text-zinc-950 shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                : 'font-medium text-zinc-500 hover:text-zinc-900'
            )}
          >
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
            {item.shortLabel ? (
              <>
                <span className="truncate sm:hidden">{item.shortLabel}</span>
                <span className="hidden truncate sm:inline">{item.label}</span>
              </>
            ) : (
              <span className="truncate">{item.label}</span>
            )}
            {item.count !== undefined && (
              <span
                className={cn(
                  'shrink-0 font-normal tabular-nums',
                  active ? 'text-zinc-500' : 'text-zinc-400'
                )}
              >
                ({item.count})
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
