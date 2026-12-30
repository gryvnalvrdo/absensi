/** Mengekstrak token Bearer dari header Authorization HTTP secara konsisten. */
export function extractBearerToken(request: Request): string | undefined {
  const raw = request.headers.get('authorization')?.trim() ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(raw);
  return match?.[1];
}
