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
  "Nama harus memuat huruf latin dan hanya boleh berisi huruf latin, angka, spasi, serta tanda baca . , ' ( ) -";

export function isAllowedPersonName(value: string): boolean {
  return /\p{Script=Latin}/u.test(value) && PERSON_NAME_PATTERN.test(value);
}

const EMPLOYEE_POSITION_PATTERN = /^[\p{Script=Latin}0-9 .,'’()\/&-]+$/u;
const POSITION_PLACEHOLDER_VALUES = new Set(['', '-', 'karyawan']);

export function isEmployeePositionUnset(
  position: string | null | undefined
): boolean {
  const normalized = normalizePersonText(position ?? '').toLowerCase();
  return normalized.length < 2 || POSITION_PLACEHOLDER_VALUES.has(normalized);
}

export function hasMultipleNameWords(
  fullName: string | null | undefined
): boolean {
  const words = normalizePersonText(fullName ?? '')
    .split(' ')
    .filter(Boolean);
  return words.length >= 2;
}

export function needsEmployeeFullNameInput(
  fullName: string | null | undefined,
  position: string | null | undefined
): boolean {
  return isEmployeePositionUnset(position) && !hasMultipleNameWords(fullName);
}

export function validateEmployeePositionInput(
  raw: string
): { valid: true; value: string } | { valid: false; error: string } {
  const clean = normalizePersonText(raw);
  if (clean.length < 2) {
    return { valid: false, error: 'Jabatan/posisi minimal 2 karakter.' };
  }
  if (clean.length > 120) {
    return { valid: false, error: 'Jabatan/posisi maksimal 120 karakter.' };
  }
  if (!/\p{Script=Latin}/u.test(clean) || !EMPLOYEE_POSITION_PATTERN.test(clean)) {
    return {
      valid: false,
      error:
        'Jabatan/posisi hanya boleh berisi huruf latin, angka, spasi, dan tanda baca umum.',
    };
  }
  if (isEmployeePositionUnset(clean)) {
    return {
      valid: false,
      error:
        'Isi jabatan/posisi spesifik Anda (bukan "Karyawan"), misal: Admin Sales, Kasir, atau Spv Ops.',
    };
  }
  return { valid: true, value: clean };
}

export function validateCompleteFullNameInput(
  raw: string
): { valid: true; value: string } | { valid: false; error: string } {
  const clean = normalizePersonText(raw);
  if (clean.length < 4 || !hasMultipleNameWords(clean)) {
    return {
      valid: false,
      error: 'Masukkan nama lengkap Anda (minimal nama depan dan nama belakang).',
    };
  }
  if (clean.length > 120) {
    return { valid: false, error: 'Nama lengkap maksimal 120 karakter.' };
  }
  if (!isAllowedPersonName(clean) || !/\p{Script=Latin}/u.test(clean)) {
    return { valid: false, error: PERSON_NAME_RULE_MESSAGE };
  }
  return { valid: true, value: clean };
}

export function validateAdminEmployeePositionInput(
  raw: string
): { valid: true; value: string } | { valid: false; error: string } {
  const clean = normalizePersonText(raw);
  if (clean.length === 0) {
    return { valid: true, value: '' };
  }
  if (isEmployeePositionUnset(clean)) {
    // Tetap izinkan placeholder lama seperti '-' atau 'Karyawan' agar data historis bisa disimpan tanpa memblokir Admin.
    if (clean.length < 2 && clean !== '-') {
      return {
        valid: false,
        error:
          'Jabatan minimal 2 karakter, atau kosongkan agar diisi sendiri oleh karyawan.',
      };
    }
    return { valid: true, value: clean };
  }
  return validateEmployeePositionInput(clean);
}

export function formatEmployeePositionLabel(
  position: string | null | undefined,
  fallback = 'Jabatan belum diisi'
): string {
  return isEmployeePositionUnset(position)
    ? fallback
    : normalizePersonText(position ?? '');
}
