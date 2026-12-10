import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const TTL_MS = 15 * 60_000;

function digest(employeeId: string, code: string): Buffer {
  return createHash('sha256').update(`device-activation:v1:${employeeId}:${code}`).digest();
}

export function newDeviceActivation(employeeId: string, now = Date.now()) {
  const raw = randomBytes(8).toString('hex').toUpperCase();
  const expiresAt = now + TTL_MS;
  return {
    code: raw.match(/.{4}/g)!.join('-'),
    expiresAt: new Date(expiresAt).toISOString(),
    marker: `activate:${expiresAt}:${digest(employeeId, raw).toString('hex')}`,
  };
}

export function acceptsDeviceActivation(
  employeeId: string, marker: string | null, input: string, now = Date.now()
): boolean {
  const parts = /^activate:(\d{13}):([a-f0-9]{64})$/.exec(marker ?? '');
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  if (!parts || now >= Number(parts[1]) || !/^[0-9A-F]{16}$/.test(code)) return false;
  return timingSafeEqual(Buffer.from(parts[2], 'hex'), digest(employeeId, code));
}
