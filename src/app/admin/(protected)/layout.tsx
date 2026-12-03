import { Suspense, type ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { AdminNav } from '@/features/admin/components/AdminNav';
import { getAdminSessionOrNull } from '@/lib/security/authGuard';

async function AdminAuthGate({ children }: { children: ReactNode }) {
  const session = await getAdminSessionOrNull();
  if (!session) {
    redirect('/admin/login');
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminNav adminName={session.adminName} />
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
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
        <div className="flex min-h-screen items-center justify-center bg-slate-50">
          <LoadingSpinner label="Memverifikasi sesi Admin..." />
        </div>
      }
    >
      <AdminAuthGate>{children}</AdminAuthGate>
    </Suspense>
  );
}
