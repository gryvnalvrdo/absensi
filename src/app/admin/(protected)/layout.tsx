import { Suspense, type ReactNode } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { AdminNav } from '@/features/admin/components/AdminNav';
import { getAdminSessionOrNull } from '@/lib/security/authGuard';

export const metadata: Metadata = {
  title: 'Panel Admin Absensi',
  robots: {
    index: false,
    follow: false,
  },
};

async function AdminAuthGate({ children }: { children: ReactNode }) {
  const session = await getAdminSessionOrNull();
  if (!session) {
    notFound();
  }

  return (
    <div className="min-h-screen bg-[#F5F3EE] text-stone-900">
      <AdminNav adminName={session.adminName} />
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">{children}</main>
    </div>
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
        <div className="flex min-h-screen items-center justify-center bg-[#F5F3EE]">
          <LoadingSpinner label="Memeriksa sesi..." />
        </div>
      }
    >
      <AdminAuthGate>{children}</AdminAuthGate>
    </Suspense>
  );
}
