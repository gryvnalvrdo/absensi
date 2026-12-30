'use client';

import { useRef, type ComponentType, type KeyboardEvent } from 'react';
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
 * Bilah tab tersegmentasi konsisten dengan navigasi keyboard panah kiri/kanan (UI-03)
 * dan target sentuh ramah HP/Tablet.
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
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (items.length <= 1) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % items.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + items.length) % items.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = items.length - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    const targetItem = items[nextIdx];
    if (targetItem) {
      onChange(targetItem.value);
      buttonRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'gap-1 rounded-[12px] border border-black/[0.08] bg-[#EDEDED]/90 p-1',
        fullWidth
          ? 'grid w-full grid-cols-2 sm:grid-flow-col sm:auto-cols-fr'
          : 'inline-grid w-fit grid-flow-col auto-cols-fr',
        className
      )}
    >
      {items.map((item, idx) => {
        const Icon = item.icon;
        const active = value === item.value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            onClick={() => onChange(item.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              'inline-flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] px-2.5 text-sm whitespace-nowrap transition-all duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[#2A58EF]/40 lg:text-[13px]',
              fullWidth && item.mobileSpanFull && 'col-span-2 sm:col-span-1',
              size === 'sm' ? 'min-h-10 px-2.5 py-1.5 lg:min-h-8 lg:py-1' : 'min-h-11 px-3 py-1.5 lg:min-h-9',
              active
                ? 'bg-white font-semibold text-[#232425] shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                : 'font-medium text-[#55595E] hover:text-[#232425]'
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
              <span className="shrink-0 font-normal text-[#55595E] tabular-nums">
                ({item.count})
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
