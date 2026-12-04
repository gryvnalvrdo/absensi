// Karakter format tak terlihat (zero-width, kontrol bidi) membuat dua nama
// tampak identik padahal berbeda.
const INVISIBLE_FORMAT_CHARS = /\p{Cf}/gu;

export function normalizePersonText(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(INVISIBLE_FORMAT_CHARS, '')
    .trim()
    .replace(/\s+/g, ' ');
}

// Nama dibatasi ke huruf Latin, angka, spasi, dan tanda baca umum. Huruf mirip
// dari aksara lain (mis. Kiril "а") bisa dipakai membuat nama kembar yang
// lolos dari status nonaktif.
const PERSON_NAME_PATTERN = /^[\p{Script=Latin}0-9 .,'’()-]+$/u;

export const PERSON_NAME_RULE_MESSAGE =
  "Nama hanya boleh berisi huruf latin, angka, spasi, dan tanda baca . , ' ( ) -";

export function isAllowedPersonName(value: string): boolean {
  return PERSON_NAME_PATTERN.test(value);
}
