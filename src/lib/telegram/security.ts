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
  let insideExpandableQuote = false;

  const updateQuoteState = (segment: string) => {
    const opens = (segment.match(/<blockquote\b[^>]*>/g) ?? []).length;
    const closes = (segment.match(/<\/blockquote>/g) ?? []).length;
    insideExpandableQuote = opens > closes
      ? true
      : closes > opens
        ? false
        : insideExpandableQuote;
  };

  for (const line of trimmed.split('\n')) {
    const closingReserve = insideExpandableQuote ? 14 : 0; // '</blockquote>\n'.length
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length + closingReserve <= maxLen) {
      current = candidate;
      updateQuoteState(line);
      continue;
    }

    if (current) {
      chunks.push(
        insideExpandableQuote ? `${current}</blockquote>` : current
      );
    }

    const reopenedPrefix = insideExpandableQuote ? '<blockquote expandable>' : '';
    const nextLine = reopenedPrefix ? `${reopenedPrefix}${line}` : line;
    if (nextLine.length <= maxLen) {
      current = nextLine;
      updateQuoteState(line);
    } else {
      chunks.push(nextLine.slice(0, maxLen));
      current = '';
      updateQuoteState(line);
    }
  }

  if (current) {
    chunks.push(insideExpandableQuote ? `${current}</blockquote>` : current);
  }

  return chunks;
}
