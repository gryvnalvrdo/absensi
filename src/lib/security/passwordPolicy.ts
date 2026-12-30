export const NEW_ADMIN_PASSWORD_RULE_MESSAGE =
  'Kata sandi minimal 8 karakter dan wajib mengandung kombinasi huruf dan angka.';

const COMMON_WEAK_PASSWORDS = new Set([
  'password1',
  'password12',
  'password123',
  'admin123',
  'admin1234',
  'qwerty123',
  'abc12345',
  '12345678a',
  'a1234567',
]);

/**
 * Validasi kebijakan kata sandi kuat khusus pembuatan akun & ganti kata sandi admin.
 * Tidak diterapkan saat login agar akun lama yang sudah terlanjur dibuat tetap bisa masuk.
 */
export function validateNewAdminPassword(
  password: string
): { valid: true } | { valid: false; error: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, error: NEW_ADMIN_PASSWORD_RULE_MESSAGE };
  }
  if (password.length > 128) {
    return {
      valid: false,
      error: 'Kata sandi maksimal 128 karakter.',
    };
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return { valid: false, error: NEW_ADMIN_PASSWORD_RULE_MESSAGE };
  }
  if (COMMON_WEAK_PASSWORDS.has(password.toLowerCase())) {
    return {
      valid: false,
      error:
        'Kata sandi terlalu mudah ditebak. Gunakan kombinasi huruf dan angka yang lebih unik.',
    };
  }
  return { valid: true };
}
