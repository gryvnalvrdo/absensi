import { createHash, randomUUID } from 'node:crypto';
import type { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  normalizeClientDeviceHash,
  parseStoredDeviceToken,
} from '@/lib/security/deviceToken';

export { normalizeClientDeviceHash, parseStoredDeviceToken };

export const DEVICE_COOKIE_NAME = 'absensi_dev_id';
const DEVICE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

export function getDeviceCookieFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name !== DEVICE_COOKIE_NAME) continue;
    const rawVal = part.slice(eqIdx + 1).trim();
    let value: string;
    try {
      value = decodeURIComponent(rawVal);
    } catch {
      continue;
    }
    if (
      value.length >= 16 &&
      value.length <= 128 &&
      /^[a-zA-Z0-9_-]+$/.test(value)
    ) {
      return value;
    }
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

export function isSameDeviceToken(
  stored: string | null | undefined,
  currentClientHash: string | null | undefined,
  currentCookieId: string | null | undefined
): boolean {
  const parsed = parseStoredDeviceToken(stored);
  const cleanClient = normalizeClientDeviceHash(currentClientHash);
  const currentCookieHashed = currentCookieId
    ? hashToken(currentCookieId)
    : null;

  if (!parsed.clientToken || !cleanClient) {
    return false;
  }

  if (parsed.clientToken !== cleanClient) {
    return false;
  }

  if (parsed.cookieToken && parsed.cookieToken !== currentCookieHashed) {
    return false;
  }

  return true;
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

/**
 * Memastikan 1 perangkat hanya dapat dipakai oleh 1 anggota yang sama pada satu hari.
 */
export async function hasOtherEmployeeDeviceConflict(
  adminClient: SupabaseClient,
  dateStr: string,
  excludeEmployeeId: string | null,
  currentClientHash: string | null | undefined,
  currentCookieId: string | null | undefined
): Promise<boolean> {
  const cleanClient = normalizeClientDeviceHash(currentClientHash);
  if (!cleanClient && !currentCookieId) {
    return false;
  }

  let query = adminClient
    .from('attendance_logs')
    .select('employee_id, check_in_device_hash, check_out_device_hash')
    .eq('attendance_date', dateStr);

  if (excludeEmployeeId) {
    query = query.neq('employee_id', excludeEmployeeId);
  }

  const { data, error } = await query;
  if (error || !data) {
    throw new Error('Gagal memeriksa pemakaian perangkat hari ini.');
  }

  for (const row of data as Array<{
    employee_id: string;
    check_in_device_hash: string | null;
    check_out_device_hash: string | null;
  }>) {
    if (
      doesStoredTokenMatchDevice(
        row.check_in_device_hash,
        cleanClient,
        currentCookieId
      ) ||
      doesStoredTokenMatchDevice(
        row.check_out_device_hash,
        cleanClient,
        currentCookieId
      )
    ) {
      return true;
    }
  }

  return false;
}

export const BOUND_DEVICE_PREFIX = 'dev:';

export interface BoundEmployeeRecord {
  id: string;
  full_name: string;
  position: string;
  is_active: boolean;
  pin_hash: string | null;
}

export function extractBoundDeviceToken(
  pinHash: string | null | undefined
): string | null {
  if (
    typeof pinHash === 'string' &&
    pinHash.startsWith(BOUND_DEVICE_PREFIX) &&
    pinHash.length > BOUND_DEVICE_PREFIX.length
  ) {
    return pinHash.slice(BOUND_DEVICE_PREFIX.length);
  }
  return null;
}

export function formatBoundDeviceToken(storedDeviceToken: string): string {
  return `${BOUND_DEVICE_PREFIX}${storedDeviceToken}`;
}

export function matchesBoundDevice(
  pinHash: string | null | undefined,
  _clientHash: string | null | undefined,
  cookieId: string | null | undefined
): boolean {
  const boundToken = extractBoundDeviceToken(pinHash);
  if (!boundToken || !cookieId) return false;
  return parseStoredDeviceToken(boundToken).cookieToken === hashToken(cookieId);
}

export async function findEmployeeBoundToDevice(
  adminClient: SupabaseClient,
  clientHash: string | null | undefined,
  cookieId: string | null | undefined
): Promise<BoundEmployeeRecord | null> {
  const cleanClient = normalizeClientDeviceHash(clientHash);
  if (!cleanClient && !cookieId) {
    return null;
  }

  const { data, error } = await adminClient
    .from('employees')
    .select('id, full_name, position, is_active, pin_hash')
    .eq('is_active', true)
    .like('pin_hash', `${BOUND_DEVICE_PREFIX}%`);

  if (error || !data) {
    throw new Error('Gagal memeriksa perangkat terdaftar karyawan.');
  }

  for (const row of data as BoundEmployeeRecord[]) {
    if (matchesBoundDevice(row.pin_hash, cleanClient, cookieId)) {
      return row;
    }
  }

  return null;
}

export async function hasOtherEmployeePermanentDeviceConflict(
  adminClient: SupabaseClient,
  excludeEmployeeId: string | null,
  clientHash: string | null | undefined,
  cookieId: string | null | undefined
): Promise<boolean> {
  const bound = await findEmployeeBoundToDevice(
    adminClient,
    clientHash,
    cookieId
  );
  if (!bound) return false;
  if (excludeEmployeeId && bound.id === excludeEmployeeId) return false;
  return true;
}
