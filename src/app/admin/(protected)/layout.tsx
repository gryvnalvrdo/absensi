import { Suspense, type ReactNode } from 'react';
import type { Metadata } from 'next';
import { io } from 'next/cache';
import { notFound } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { AdminNav } from '@/features/admin/components/AdminNav';
import {
  AdminNameProvider,
  AdminTopBar,
} from '@/features/admin/components/AdminTopBar';
import { getAdminSessionOrNull } from '@/lib/security/authGuard';

export const metadata: Metadata = {
  title: 'Panel Admin Absensi GMM',
  robots: {
    index: false,
    follow: false,
  },
};

async function AdminAuthGate({ children }: { children: ReactNode }) {
  // Supabase membaca Date.now() setelah cookies(); dengan partialPrefetching
  // cookies() bisa resolve saat runtime prerender, jadi tunda pemeriksaan sesi
  // ke waktu request (lihat docs Next.js `io`: "Synchronous IO after request data").
  await io();
  const session = await getAdminSessionOrNull();
  if (!session) {
    notFound();
  }

  return (
    <AdminNameProvider adminName={session.adminName}>
      <div className="flex min-h-dvh flex-col overflow-x-clip bg-[#FAFAFA] text-[#232425] lg:flex-row">
        <AdminNav adminName={session.adminName} />
        <div className="flex min-w-0 flex-1 flex-col">
          <AdminTopBar adminName={session.adminName} />
          <main className="min-w-0 flex-1 pb-24 md:pb-10">
            <div className="mx-auto max-w-6xl px-3.5 py-4 sm:px-6 sm:py-5 lg:px-8">
              {children}
            </div>
          </main>
        </div>
      </div>
    </AdminNameProvider>
  );
}

export default function AdminProtectedLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#FAFAFA]">
          <LoadingSpinner label="Memeriksa sesi..." />
        </div>
      }
    >
      <AdminAuthGate>{children}</AdminAuthGate>
    </Suspense>
  );
}
