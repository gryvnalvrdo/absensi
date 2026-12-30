import { apiError, apiOk } from '@/lib/apiResponse';
import { loadMonthlyRecapForAdmin } from '@/lib/attendance/monthlyRecapServer';
import { paginateList, parseOptionalPagination } from '@/lib/pagination';
import { requireAdmin } from '@/lib/security/authGuard';
import { isSameOriginRequest } from '@/lib/security/originCheck';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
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

    const search = (searchParams.get('search') ?? '').trim().toLowerCase();
    const filteredRows = search
      ? result.rows.filter(
          (r) =>
            r.fullName.toLowerCase().includes(search) ||
            r.position.toLowerCase().includes(search)
        )
      : result.rows;
    const paginationParams = parseOptionalPagination(searchParams, 50, 200);
    const paginated = paginateList(filteredRows, paginationParams);

    return apiOk(
      {
        ...result,
        rows: paginated.items,
        pagination: paginated.pagination,
        monthLabel,
      },
      200,
      NO_STORE
    );
  } catch (err) {
    console.error('GET /api/admin/monthly error:', err);
    return apiError('Terjadi kesalahan saat memuat rekap bulanan.', 500, NO_STORE);
  }
}
