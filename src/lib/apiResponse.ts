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

export function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const firstIp = forwardedFor.split(',')[0]?.trim();
    if (firstIp) return firstIp;
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  return 'unknown';
}
