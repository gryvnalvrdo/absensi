'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { cn } from 'cn';

interface InfoTooltipProps {
  label: string;
  content: string;
  className?: string;
}

/**
 * Tooltip aksesibel & stabil saat diklik:
 * - Hover membuka pratinjau tanpa mengganggu klik (`hoverOpen` terpisah dari `pinnedOpen`).
 * - Klik/tap mengunci panel tetap terbuka hingga klik di luar atau tekan Escape (`BUG-05`).
 * - Posisi menyesuaikan tepi viewport agar tidak menimpa judul halaman.
 */
export function InfoTooltip({ label, content, className }: InfoTooltipProps) {
  const [hoverOpen, setHoverOpen] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [placement, setPlacement] = useState<'top' | 'bottom'>('top');
  const [horizAlign, setHorizAlign] = useState<'center' | 'left' | 'right'>(
    'center'
  );
  const tooltipId = useId();
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const open = hoverOpen || pinnedOpen;

  const updatePlacement = useCallback(() => {
    if (typeof window === 'undefined' || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    setPlacement(rect.top < 140 ? 'bottom' : 'top');
    if (rect.left < 140) {
      setHorizAlign('left');
    } else if (window.innerWidth - rect.right < 140) {
      setHorizAlign('right');
    } else {
      setHorizAlign('center');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setPinnedOpen(false);
        setHoverOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinnedOpen(false);
        setHoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <span
      ref={rootRef}
      className={cn('relative inline-flex items-center', className)}
      onMouseLeave={() => setHoverOpen(false)}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          updatePlacement();
          setPinnedOpen((prev) => !prev);
        }}
        onMouseEnter={() => {
          updatePlacement();
          setHoverOpen(true);
        }}
        onFocus={() => {
          updatePlacement();
          setHoverOpen(true);
        }}
        onBlur={() => setHoverOpen(false)}
        className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-full text-[#5F6368] transition-colors duration-150 hover:bg-zinc-100 hover:text-[#232425] focus-visible:ring-2 focus-visible:ring-[#2A58EF]/40 focus-visible:outline-none lg:min-h-7 lg:min-w-7"
      >
        <HelpCircle className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
      </button>

      {open && (
        <span
          id={tooltipId}
          role="tooltip"
          className={cn(
            'animate-in fade-in-0 zoom-in-95 absolute z-50 w-64 rounded-xl bg-[#232425] px-3 py-2.5 text-left text-xs leading-relaxed font-normal text-white shadow-lg ring-1 ring-black/10 duration-150',
            placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
            horizAlign === 'center' && 'left-1/2 -translate-x-1/2',
            horizAlign === 'left' && 'left-0',
            horizAlign === 'right' && 'right-0'
          )}
        >
          {content}
        </span>
      )}
    </span>
  );
}
