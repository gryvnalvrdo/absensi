import { createHash, randomUUID } from 'node:crypto';
import type { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  normalizeClientDeviceHash,
  parseStoredDeviceToken,
} from '@/lib/security/deviceToken';
import {
  EMPLOYEE_SESSION_TTL_MS,
  hashCookieForProof,
  signEmployeeSessionToken,
  verifyEmployeeSessionToken,
} from '@/lib/security/signedProofs';

export { normalizeClientDeviceHash, parseStoredDeviceToken };

export const DEVICE_COOKIE_NAME = 'absensi_dev_id';
export const EMPLOYEE_SESSION_COOKIE_NAME = 'absensi_emp_session';
const DEVICE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
const EMPLOYEE_SESSION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

function readNamedCookie(request: Request, cookieName: string): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name !== cookieName) continue;
    const rawVal = part.slice(eqIdx + 1).trim();
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return null;
    }
  }
  return null;
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

export function getDeviceCookieFromRequest(request: Request): string | null {
  const value = readNamedCookie(request, DEVICE_COOKIE_NAME);
  if (
    value &&
    value.length >= 16 &&
    value.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(value)
  ) {
    return value;
  }
  return null;
}

export function getEmployeeSessionCookieFromRequest(
  request: Request
): string | null {
  const value = readNamedCookie(request, EMPLOYEE_SESSION_COOKIE_NAME);
  if (value && value.length >= 20 && value.length <= 1024) {
    return value;
  }
  return null;
}

export function resolveOrCreateDeviceCookie(request: Request): {
  cookieId: string;
  isNew: boolean;
} {
  const existing = getDeviceCookieFromRequest(request);
  if (existing) {
    return { cookieId: existing, isNew: false };
  }
  return { cookieId: randomUUID(), isNew: true };
}

export function attachDeviceCookie<T>(
  response: NextResponse<T>,
  cookieId: string
): NextResponse<T> {
  response.cookies.set(DEVICE_COOKIE_NAME, cookieId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: DEVICE_COOKIE_MAX_AGE_SECONDS,
  });
  return response;
}

export function attachEmployeeSessionCookie<T>(
  response: NextResponse<T>,
  signedToken: string
): NextResponse<T> {
  response.cookies.set(EMPLOYEE_SESSION_COOKIE_NAME, signedToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: EMPLOYEE_SESSION_COOKIE_MAX_AGE_SECONDS,
  });
  return response;
}

export function clearEmployeeSessionCookie<T>(
  response: NextResponse<T>
): NextResponse<T> {
  response.cookies.set(EMPLOYEE_SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return response;
}

export function buildEmployeeSessionTokenForCookie(
  employeeId: string,
  cookieId: string
): string {
  return signEmployeeSessionToken({
    employeeId,
    cookieHash: hashCookieForProof(cookieId),
    exp: Date.now() + EMPLOYEE_SESSION_TTL_MS,
  });
}

export function buildStoredDeviceToken(
  clientHash: string,
  cookieId: string | null
): string {
  const cleanClient =
    normalizeClientDeviceHash(clientHash) ?? clientHash.trim().toLowerCase();
  if (!cookieId) {
    return `c:${cleanClient}`;
  }
  return `c:${cleanClient}|k:${hashToken(cookieId)}`;
}

export function doesStoredTokenMatchCookie(
  stored: string | null | undefined,
  currentCookieId: string | null | undefined
): boolean {
  if (!stored || !currentCookieId) return false;
  const parsed = parseStoredDeviceToken(stored);
  const currentCookieHashed = hashToken(currentCookieId);
  return Boolean(parsed.cookieToken && parsed.cookieToken === currentCookieHashed);
}

export function doesStoredTokenMatchDevice(
  stored: string | null | undefined,
  currentClientHash: string | null | undefined,
  currentCookieId: string | null | undefined
): boolean {
  if (!stored) return false;
  const parsed = parseStoredDeviceToken(stored);
  const cleanClient = normalizeClientDeviceHash(currentClientHash);
  const currentCookieHashed = currentCookieId
    ? hashToken(currentCookieId)
    : null;

  if (parsed.clientToken && cleanClient && parsed.clientToken === cleanClient) {
    return true;
  }
  if (
    parsed.cookieToken &&
    currentCookieHashed &&
    parsed.cookieToken === currentCookieHashed
  ) {
    return true;
  }
  return false;
}

export interface VerifiedEmployeeSession {
  employee: {
    id: string;
    full_name: string;
    position: string;
  };
  upgradedToken: string | null;
}

export async function resolveVerifiedEmployeeForDevice(
  adminClient: SupabaseClient,
  request: Request
): Promise<VerifiedEmployeeSession | null> {
  const cookieId = getDeviceCookieFromRequest(request);
  if (!cookieId) {
    return null;
  }

  const cookieProofHash = hashCookieForProof(cookieId);
  const rawEmpSession = getEmployeeSessionCookieFromRequest(request);
  if (rawEmpSession) {
    const payload = verifyEmployeeSessionToken(rawEmpSession, cookieProofHash);
    if (payload) {
      const { data: empRow, error: empErr } = await adminClient
        .from('employees')
        .select('id, full_name, position, is_active')
        .eq('id', payload.employeeId)
        .eq('is_active', true)
        .maybeSingle();

      if (!empErr && empRow) {
        return {
          employee: {
            id: empRow.id as string,
            full_name: empRow.full_name as string,
            position: empRow.position as string,
          },
          upgradedToken: null,
        };
      }
    }
  }

  // Upgrade mulus untuk karyawan yang sudah absen di browser ini sebelum Gelombang 2
  const cookieNeedle = `k:${hashToken(cookieId)}`;
  const cutoffDate = new Date(Date.now() - 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const { data: recentLog, error: logErr } = await adminClient
    .from('attendance_logs')
    .select('employee_id')
    .gte('attendance_date', cutoffDate)
    .or(
      `check_in_device_hash.ilike.%${cookieNeedle}%,check_out_device_hash.ilike.%${cookieNeedle}%`
    )
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (logErr || !recentLog) {
    return null;
  }

  const { data: matchedEmp, error: matchedEmpErr } = await adminClient
    .from('employees')
    .select('id, full_name, position, is_active')
    .eq('id', recentLog.employee_id as string)
    .eq('is_active', true)
    .maybeSingle();

  if (matchedEmpErr || !matchedEmp) {
    return null;
  }

  return {
    employee: {
      id: matchedEmp.id as string,
      full_name: matchedEmp.full_name as string,
      position: matchedEmp.position as string,
    },
    upgradedToken: buildEmployeeSessionTokenForCookie(
      matchedEmp.id as string,
      cookieId
    ),
  };
}
