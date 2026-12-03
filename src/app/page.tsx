import { Suspense } from 'react';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { AttendanceFlow } from '@/features/attendance/components/AttendanceFlow';

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50">
          <LoadingSpinner label="Memuat halaman absensi..." />
        </div>
      }
    >
      <AttendanceFlow />
    </Suspense>
  );
}
