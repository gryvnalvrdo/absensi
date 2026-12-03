/**
 * Memastikan permintaan API berasal dari host/origin yang sama dengan aplikasi
 * untuk mencegah pengiriman ulang dari domain eksternal atau skrip lintas situs.
 */
export function isSameOriginRequest(request: Request): boolean {
  const originHeader = request.headers.get('origin');
  if (!originHeader) {
    return true;
  }

  let originHost: string;
  try {
    originHost = new URL(originHeader).host.toLowerCase();
  } catch {
    return false;
  }

  const forwardedHost = request.headers.get('x-forwarded-host');
  const hostHeader = request.headers.get('host');
  let expectedHost = (forwardedHost ?? hostHeader ?? '').split(',')[0]?.trim().toLowerCase();

  if (!expectedHost) {
    try {
      expectedHost = new URL(request.url).host.toLowerCase();
    } catch {
      return false;
    }
  }

  return originHost.length > 0 && originHost === expectedHost;
}
