'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[AppError]', error);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#F9FAFB] px-4 py-10">
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600">
          <AlertCircle className="h-5 w-5" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-base font-bold text-zinc-950">
            Halaman Tidak Dapat Dimuat
          </h1>
          <p className="text-xs leading-relaxed text-zinc-600">
            Terjadi gangguan sementara saat menampilkan halaman ini. Muat ulang
            atau kembali ke halaman utama untuk mencoba lagi.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button
            type="button"
            onClick={() => reset()}
            className="min-h-10 bg-primary px-4 text-xs font-semibold text-white hover:bg-zinc-800"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Coba Muat Ulang
          </Button>
          <Link
            href="/"
            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
          >
            Kembali ke Halaman Utama
          </Link>
        </div>
      </div>
    </div>
  );
}
