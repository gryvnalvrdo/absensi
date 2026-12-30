import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const LOCATION_TOKEN_TTL_MS = 120_000;
export const MAX_SESSION_TO_SUBMIT_JUMP_METERS = 150;
export const EMPLOYEE_SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export interface EmployeeSessionPayload {
  employeeId: string;
  cookieHash: string;
  exp: number;
}

export interface LocationTokenPayload {
  lat: number;
  lng: number;
  acc: number;
  officeId: string | null;
  officeName: string | null;
  cookieHash: string;
  exp: number;
}

export interface SessionProofPayload {
  token: string;
  employeeId: string;
  actionType: 'check_in' | 'check_out';
  deviceHash: string;
  cookieHash: string;
  lat: number;
  lng: number;
  exp: number;
}

function getLegacyProofSecret(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    ''
  );
}

function getProofSecret(explicitSecret?: string): string {
  if (explicitSecret && explicitSecret.trim().length > 0) {
    return explicitSecret.trim();
  }
  const dedicated = process.env.ATTENDANCE_PROOF_SECRET?.trim() || '';
  const fromEnv = dedicated || getLegacyProofSecret();
  if (!fromEnv) {
    throw new Error('Server proof secret is not configured.');
  }
  return fromEnv;
}

function deriveHmacKey(secret: string): Buffer {
  return createHash('sha256')
    .update(`absensi:proof-key:v1:${secret}`)
    .digest();
}

function signPayload(payload: object, secret?: string): string {
  const key = deriveHmacKey(getProofSecret(secret));
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = createHmac('sha256', key).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyWithSecret<T>(encoded: string, sig: string, secret: string): T | null {
  try {
    const key = deriveHmacKey(secret);
    const expectedSig = createHmac('sha256', key).update(encoded).digest();
    const providedSig = Buffer.from(sig, 'base64url');
    if (
      providedSig.length !== expectedSig.length ||
      !timingSafeEqual(providedSig, expectedSig)
    ) {
      return null;
    }
    const decoded = Buffer.from(encoded, 'base64url').toString('utf8');
    return JSON.parse(decoded) as T;
  } catch {
    return null;
  }
}

function verifySignedPayload<T>(
  rawToken: string | null | undefined,
  secret?: string
): T | null {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const parts = rawToken.trim().split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const primarySecret = getProofSecret(secret);
    const primaryResult = verifyWithSecret<T>(encoded, sig, primarySecret);
    if (primaryResult !== null) {
      return primaryResult;
    }

    // Masa transisi aman: bila ATTENDANCE_PROOF_SECRET baru dipasang, token lama
    // yang sebelumnya ditandatangani dengan legacy secret tetap diverifikasi.
    if (!secret && process.env.ATTENDANCE_PROOF_SECRET?.trim()) {
      const legacySecret = getLegacyProofSecret();
      if (legacySecret && legacySecret !== primarySecret) {
        return verifyWithSecret<T>(encoded, sig, legacySecret);
      }
    }

    return null;
  } catch {
    return null;
  }
}

export function hashCookieForProof(
  cookieId: string | null | undefined
): string {
  if (!cookieId || !cookieId.trim()) {
    return '';
  }
  return createHash('sha256')
    .update(cookieId.trim())
    .digest('hex')
    .slice(0, 24);
}

export function signLocationToken(
  payload: LocationTokenPayload,
  secret?: string
): string {
  return signPayload(payload, secret);
}

export function verifyLocationToken(
  token: string | null | undefined,
  expectedCookieHash: string,
  secret?: string,
  nowMs = Date.now()
): LocationTokenPayload | null {
  const payload = verifySignedPayload<LocationTokenPayload>(token, secret);
  if (!payload || typeof payload !== 'object') return null;

  if (
    typeof payload.lat !== 'number' ||
    !Number.isFinite(payload.lat) ||
    typeof payload.lng !== 'number' ||
    !Number.isFinite(payload.lng) ||
    typeof payload.acc !== 'number' ||
    !Number.isFinite(payload.acc) ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp) ||
    typeof payload.cookieHash !== 'string'
  ) {
    return null;
  }

  if (payload.exp <= nowMs) {
    return null;
  }

  if (payload.cookieHash !== expectedCookieHash) {
    return null;
  }

  return payload;
}

export function signSessionProof(
  payload: SessionProofPayload,
  secret?: string
): string {
  return signPayload(payload, secret);
}

export function verifySessionProof(
  proof: string | null | undefined,
  expected: {
    token: string;
    employeeId: string;
    actionType: 'check_in' | 'check_out';
    deviceHash: string;
    cookieHash: string;
  },
  secret?: string,
  nowMs = Date.now()
): SessionProofPayload | null {
  const payload = verifySignedPayload<SessionProofPayload>(proof, secret);
  if (!payload || typeof payload !== 'object') return null;

  if (
    typeof payload.token !== 'string' ||
    typeof payload.employeeId !== 'string' ||
    (payload.actionType !== 'check_in' && payload.actionType !== 'check_out') ||
    typeof payload.deviceHash !== 'string' ||
    typeof payload.cookieHash !== 'string' ||
    typeof payload.lat !== 'number' ||
    !Number.isFinite(payload.lat) ||
    typeof payload.lng !== 'number' ||
    !Number.isFinite(payload.lng) ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp)
  ) {
    return null;
  }

  if (payload.exp <= nowMs) {
    return null;
  }

  if (
    payload.token !== expected.token ||
    payload.employeeId !== expected.employeeId ||
    payload.actionType !== expected.actionType ||
    payload.deviceHash !== expected.deviceHash
  ) {
    return null;
  }

  if (payload.cookieHash !== expected.cookieHash) {
    return null;
  }

  return payload;
}

export function signEmployeeSessionToken(
  payload: EmployeeSessionPayload,
  secret?: string
): string {
  return signPayload(payload, secret);
}

export function verifyEmployeeSessionToken(
  token: string | null | undefined,
  expectedCookieHash: string,
  secret?: string,
  nowMs = Date.now()
): EmployeeSessionPayload | null {
  const payload = verifySignedPayload<EmployeeSessionPayload>(token, secret);
  if (!payload || typeof payload !== 'object') return null;

  if (
    typeof payload.employeeId !== 'string' ||
    payload.employeeId.length < 10 ||
    typeof payload.cookieHash !== 'string' ||
    !payload.cookieHash ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp)
  ) {
    return null;
  }

  if (payload.exp <= nowMs) {
    return null;
  }

  if (payload.cookieHash !== expectedCookieHash) {
    return null;
  }

  return payload;
}
