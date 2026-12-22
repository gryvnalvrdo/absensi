import { apiError, apiOk } from '@/lib/apiResponse';
import { isSameOriginRequest } from '@/lib/security/originCheck';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError(
      'Permintaan tidak berasal dari domain aplikasi yang sah.',
      403,
      NO_STORE
    );
  }

  return apiOk({ boundEmployee: null }, 200, NO_STORE);
}
