import { createHash, timingSafeEqual } from 'node:crypto';

export function escapeTelegramHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function isValidSecretToken(
  provided: string | null | undefined,
  expected: string | undefined
): boolean {
  if (!provided || !expected || expected.trim().length < 8) {
    return false;
  }
  const a = createHash('sha256').update(provided.trim()).digest();
  const b = createHash('sha256').update(expected.trim()).digest();
  return timingSafeEqual(a, b);
}
