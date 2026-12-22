import type { Metadata } from 'next';
import Link from 'next/link';

// Judul & robots ditetapkan di sini agar metadata segmen yang memanggil
// notFound() (mis. layout admin) tidak ikut tampil: semua 404 harus seragam.
export const metadata: Metadata = {
  title: 'Halaman Tidak Ditemukan',
  robots: {
    index: false,
    follow: false,
  },
};

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F9FAFB] px-4 py-8">
      <div className="w-full max-w-sm rounded-xl border border-zinc-200/90 bg-white p-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand-logo.png"
            alt="Logo GMM"
            className="h-full w-full object-contain"
          />
        </div>
        <p className="mt-4 text-xs font-semibold tracking-wider text-zinc-500 uppercase">
          404
        </p>
        <h1 className="mt-1 text-lg font-bold text-zinc-950">
          Halaman Tidak Ditemukan
        </h1>
        <p className="mt-1.5 text-sm text-zinc-500">
          Halaman yang Anda cari tidak tersedia atau alamatnya salah.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-zinc-950 px-4 text-sm font-semibold text-white transition-colors outline-none hover:bg-zinc-800 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Kembali ke Halaman Absensi
        </Link>
      </div>
    </main>
  );
}
