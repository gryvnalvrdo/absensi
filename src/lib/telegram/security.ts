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

const UPPERCASE_POSITION_ACRONYMS = new Set([
  'HRGA',
  'HR',
  'GA',
  'IT',
  'SPV',
  'MGR',
  'CNM',
  'DS',
  'OB',
  'PIC',
  'QA',
  'CS',
  'CEO',
  'CFO',
  'COO',
  'CTO',
  'UI',
  'UX',
  'BO',
  'FO',
  'SO',
  'AM',
  'BM',
  'GM',
  'SM',
  'TL',
  'DM',
  'OM',
]);

function capitalizeSegment(segment: string): string {
  if (!segment) return segment;
  const first = segment.charAt(0).toUpperCase();
  const rest = segment.slice(1).toLowerCase();
  return `${first}${rest}`;
}

function titleCaseToken(token: string, preserveAcronyms: boolean): string {
  if (!token) return token;
  if (preserveAcronyms) {
    const cleanAlpha = token.replace(/[^a-zA-Z]/g, '').toUpperCase();
    if (cleanAlpha && UPPERCASE_POSITION_ACRONYMS.has(cleanAlpha)) {
      return token.toUpperCase();
    }
  }
  return token
    .split('-')
    .map((part) => capitalizeSegment(part))
    .join('-');
}

export function toTitleCaseName(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((word) => titleCaseToken(word, false))
    .join(' ');
}

export function toTitleCasePosition(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((word) => titleCaseToken(word, true))
    .join(' ');
}

export function shiftIsoDateString(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map((v) => Number.parseInt(v, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return dateStr;
  }
  const dt = new Date(
    Date.UTC(parts[0]!, parts[1]! - 1, parts[2]! + deltaDays)
  );
  return dt.toISOString().slice(0, 10);
}

export function splitTelegramHtmlChunks(
  html: string,
  maxLen = 3800
): string[] {
  const trimmed = html.trim();
  if (trimmed.length <= maxLen) {
    return trimmed ? [trimmed] : [];
  }

  const chunks: string[] = [];
  let current = '';

  for (const line of trimmed.split('\n')) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= maxLen) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = '';
    }

    if (line.length <= maxLen) {
      current = line;
    } else {
      chunks.push(line.slice(0, maxLen));
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}
