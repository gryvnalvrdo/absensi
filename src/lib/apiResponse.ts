import { NextResponse } from 'next/server';
import type { ApiResponse } from '@/types/attendance';

export function apiOk<T>(
  data: T,
  status = 200,
  extraHeaders?: HeadersInit
): NextResponse<ApiResponse<T>> {
  return NextResponse.json(
    {
      success: true,
      data,
    },
    { status, headers: extraHeaders }
  );
}

export function apiError(
  error: string,
  status = 400,
  extraHeaders?: HeadersInit
): NextResponse<ApiResponse<never>> {
  return NextResponse.json(
    {
      success: false,
      error,
    },
    { status, headers: extraHeaders }
  );
}

/**
 * Alamat klien untuk kunci rate limit. `x-real-ip` diisi oleh platform
 * (Vercel/reverse proxy) dan tidak bisa ditentukan klien. Item pertama
 * `X-Forwarded-For` bisa ditulis bebas oleh klien, jadi bila header itu
 * yang dipakai, ambil item terakhir yang ditambahkan proxy tepercaya.
 */
export function getClientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);

  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const parts = forwardedFor
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    const lastIp = parts[parts.length - 1];
    if (lastIp) return lastIp.slice(0, 64);
  }

  return 'unknown';
}
