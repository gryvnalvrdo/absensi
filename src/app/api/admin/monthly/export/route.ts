import { NextResponse } from 'next/server';
import { apiError } from '@/lib/apiResponse';
import { generateMonthlyRecapCsv } from '@/lib/attendance/monthlyRecap';
import { loadMonthlyRecapForAdmin } from '@/lib/attendance/monthlyRecapServer';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403
    );
  }

  const auth = await requireAdmin();
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const { result, monthLabel } = await loadMonthlyRecapForAdmin({
      rawMonth: searchParams.get('month'),
      officeFilter: searchParams.get('office'),
    });

    const csv = generateMonthlyRecapCsv(result.rows, monthLabel);

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="rekap-bulanan-${result.month}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    console.error('GET /api/admin/monthly/export error:', err);
    return apiError('Terjadi kesalahan saat mengekspor CSV bulanan.', 500);
  }
}
