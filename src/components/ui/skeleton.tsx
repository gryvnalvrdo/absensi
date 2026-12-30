import type { ComponentProps } from 'react';
import { cn } from 'cn';

export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      aria-hidden="true"
      className={cn('skeleton-shimmer rounded-lg bg-zinc-200/70', className)}
      {...props}
    />
  );
}

export function TableRowsSkeleton({
  rows = 6,
  cols = 5,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat data..."
      className="surface-card overflow-hidden p-4"
    >
      <div className="space-y-3">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={rIdx}
            className="grid items-center gap-3 border-b border-zinc-100 pb-3 last:border-b-0 last:pb-0"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((__, cIdx) => (
              <Skeleton
                key={cIdx}
                className={cn(
                  'h-4',
                  cIdx === 0 ? 'w-4/5' : cIdx === cols - 1 ? 'ml-auto w-20' : 'w-3/4'
                )}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CardListSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat tampilan..."
      className="grid grid-cols-1 gap-3 md:grid-cols-2"
    >
      {Array.from({ length: cards }).map((_, idx) => (
        <div key={idx} className="surface-card space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-6 w-20 rounded-full" />
          </div>
          <Skeleton className="h-3.5 w-2/3" />
          <div className="flex items-center justify-between gap-2 pt-1">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-9 w-24 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Memuat ringkasan dashboard..." className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-7 w-56" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-10 w-36 rounded-full" />
          <Skeleton className="h-10 w-40 rounded-full" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="surface-card space-y-3 p-4">
            <div className="flex items-center justify-between">
              <Skeleton className="h-8 w-8 rounded-lg" />
              <Skeleton className="h-6 w-6 rounded-full" />
            </div>
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-3.5 w-28" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="surface-card space-y-3 p-4">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-9 w-full rounded-xl" />
        </div>
        <div className="surface-card space-y-3 p-4">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-9 w-full rounded-xl" />
        </div>
      </div>

      <TableRowsSkeleton rows={5} cols={5} />
    </div>
  );
}
