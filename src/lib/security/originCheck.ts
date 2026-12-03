/**
 * Memastikan permintaan API berasal dari host/origin yang sama dengan aplikasi
 * untuk mencegah pengiriman ulang dari domain eksternal atau skrip lintas situs.
 */
export function isSameOriginRequest(request: Request): boolean {
  const method = request.method.toUpperCase();
  const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);

  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (secFetchSite) {
    if (isMutating && secFetchSite !== 'same-origin') {
      return false;
    }
    if (!isMutating && secFetchSite === 'cross-site') {
      return false;
    }
  }

  const forwardedHost = request.headers.get('x-forwarded-host');
  const hostHeader = request.headers.get('host');
  let expectedHost = (forwardedHost ?? hostHeader ?? '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();

  if (!expectedHost) {
    try {
      expectedHost = new URL(request.url).host.toLowerCase();
    } catch {
      return false;
    }
  }

  if (!expectedHost) {
    return false;
  }

  const originHeader = request.headers.get('origin');
  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      return originHost.length > 0 && originHost === expectedHost;
    } catch {
      return false;
    }
  }

  const refererHeader = request.headers.get('referer');
  if (refererHeader) {
    try {
      const refererHost = new URL(refererHeader).host.toLowerCase();
      return refererHost.length > 0 && refererHost === expectedHost;
    } catch {
      return false;
    }
  }

  return !isMutating;
}
