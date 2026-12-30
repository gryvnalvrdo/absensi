'use client';

import { useEffect } from 'react';
import Link from 'next/link';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[GlobalError]', error);
  }, [error]);

  return (
    <html lang="id">
      <body className="flex min-h-dvh items-center justify-center bg-[#F9FAFB] px-4 py-10 font-sans text-zinc-950">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-base font-bold text-zinc-950">
            Terjadi Gangguan Aplikasi
          </h1>
          <p className="text-xs leading-relaxed text-zinc-600">
            Silakan muat ulang halaman ini. Jika gangguan berlanjut, kembali ke
            halaman utama.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => reset()}
              className="min-h-10 rounded-lg bg-zinc-900 px-4 text-xs font-semibold text-white hover:bg-zinc-800"
            >
              Coba Muat Ulang
            </button>
            <Link
              href="/"
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Kembali ke Halaman Utama
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
