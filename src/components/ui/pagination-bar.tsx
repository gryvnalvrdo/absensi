'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface PaginationBarProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextPageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
}

export function PaginationBar({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100],
  itemLabel = 'data',
}: PaginationBarProps) {
  if (totalItems === 0) {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startItem = (safePage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, safePage * pageSize);

  return (
    <div className="flex flex-col gap-2.5 border-t border-zinc-200/80 bg-zinc-50/40 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
        <span className="tabular-nums">
          Menampilkan <strong className="font-semibold text-zinc-900">{startItem}-{endItem}</strong>{' '}
          dari <strong className="font-semibold text-zinc-900">{totalItems}</strong> {itemLabel}
        </span>

        {onPageSizeChange && (
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-500">•</span>
            <Select
              value={String(pageSize)}
              onValueChange={(val) => {
                const parsed = Number.parseInt(val ?? '', 10);
                if (Number.isFinite(parsed) && parsed > 0) {
                  onPageSizeChange(parsed);
                }
              }}
            >
              <SelectTrigger
                aria-label="Jumlah baris per halaman"
                className="h-8 w-auto min-w-[84px] border-zinc-200 bg-white text-xs"
              >
                <SelectValue>{pageSize} / hal</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map((opt) => (
                  <SelectItem key={opt} value={String(opt)}>
                    {opt} / hal
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 sm:justify-end">
        <span className="text-xs font-medium tabular-nums text-zinc-600">
          Hal {safePage}/{totalPages}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Halaman sebelumnya"
            className="min-h-11 border-zinc-200 bg-white px-2.5 text-xs text-zinc-700 hover:bg-zinc-50 disabled:opacity-45 sm:min-h-8"
          >
            <ChevronLeft className="h-3.5 w-3.5 sm:mr-1" />
            <span className="hidden sm:inline">Sebelumnya</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Halaman berikutnya"
            className="min-h-11 border-zinc-200 bg-white px-2.5 text-xs text-zinc-700 hover:bg-zinc-50 disabled:opacity-45 sm:min-h-8"
          >
            <span className="hidden sm:inline">Berikutnya</span>
            <ChevronRight className="h-3.5 w-3.5 sm:ml-1" />
          </Button>
        </div>
      </div>
    </div>
  );
}
