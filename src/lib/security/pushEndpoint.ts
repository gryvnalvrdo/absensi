export const MAX_PUSH_SUBSCRIBERS = 100;

const ALLOWED_PUSH_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'updates-autopush.stage.mozaws.net',
  'updates-autopush.dev.mozaws.net',
  'web.push.apple.com',
  'wns.windows.com',
]);

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.apple.com',
  '.notify.windows.com',
  '.push.services.mozilla.com',
  '.webpush.opera.com',
  '.push.samsungosp.com',
];

function isIpLiteral(hostname: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  if (hostname.includes(':') || hostname.startsWith('[')) return true;
  return false;
}

export function isAllowedPushEndpoint(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username !== '' || parsed.password !== '') return false;
  if (parsed.port !== '') return false;

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || isIpLiteral(host)) {
    return false;
  }

  if (ALLOWED_PUSH_EXACT_HOSTS.has(host)) {
    return true;
  }

  return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function filterPushTargets<
  T extends { employeeId: string | null },
>(
  subscribers: T[],
  options: {
    excludeEmployeeIds?: Set<string>;
    onlyEmployeeIds?: Set<string>;
  }
): T[] {
  return subscribers.filter((sub) => {
    if (options.onlyEmployeeIds) {
      if (!sub.employeeId || !options.onlyEmployeeIds.has(sub.employeeId)) {
        return false;
      }
    }
    if (
      options.excludeEmployeeIds &&
      sub.employeeId &&
      options.excludeEmployeeIds.has(sub.employeeId)
    ) {
      return false;
    }
    return true;
  });
}
