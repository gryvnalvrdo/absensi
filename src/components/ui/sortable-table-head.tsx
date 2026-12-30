'use client';

import { ChevronDown, ChevronUp, ChevronsUpDown } from 'lucide-react';
import { cn } from 'cn';
import { TableHead } from '@/components/ui/table';

export type SortDirection = 'asc' | 'desc';

interface SortableTableHeadProps {
  label: string;
  active: boolean;
  direction: SortDirection;
  onSort: () => void;
  align?: 'left' | 'right';
  className?: string;
}

export function SortableTableHead({
  label,
  active,
  direction,
  onSort,
  align = 'left',
  className,
}: SortableTableHeadProps) {
  return (
    <TableHead
      aria-sort={
        active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'
      }
      className={cn(
        'h-10 text-[13px] font-medium whitespace-nowrap',
        align === 'right' && 'text-right',
        className
      )}
    >
      <button
        type="button"
        onClick={onSort}
        className={cn(
          'inline-flex items-center gap-1 rounded-md py-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20',
          align === 'right' && 'flex-row-reverse',
          active
            ? 'font-semibold text-[#232425]'
            : 'font-medium text-[#5F6368] hover:text-[#232425]'
        )}
      >
        <span>{label}</span>
        {active ? (
          direction === 'asc' ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#232425]" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#232425]" />
          )
        ) : (
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[#5F6368]" />
        )}
      </button>
    </TableHead>
  );
}
