import { DEFAULT_ADMIN_USERNAME_DOMAIN } from '@/lib/constants';

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,39}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function getAdminUsernameDomain(): string {
  const fromEnv = process.env.ADMIN_USERNAME_DOMAIN?.trim().toLowerCase();
  return fromEnv && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(fromEnv)
    ? fromEnv
    : DEFAULT_ADMIN_USERNAME_DOMAIN;
}

export function formatAdminAccountLoginLabel(
  email: string,
  domain = getAdminUsernameDomain()
): { email: string; username: string | null } {
  const normalized = email.trim().toLowerCase();
  const suffix = `@${domain.toLowerCase()}`;
  const username = normalized.endsWith(suffix)
    ? normalized.slice(0, -suffix.length)
    : null;
  return { email: normalized, username };
}

export function validateAndResolveAdminIdentifier(
  identifier: string,
  domain = getAdminUsernameDomain()
):
  | { valid: true; email: string; username: string | null }
  | { valid: false; error: string } {
  const trimmed = identifier.trim().toLowerCase();
  if (!trimmed) {
    return { valid: false, error: 'Username atau email admin wajib diisi.' };
  }
  if (trimmed.length > 120) {
    return {
      valid: false,
      error: 'Username atau email admin maksimal 120 karakter.',
    };
  }

  if (trimmed.includes('@')) {
    if (!EMAIL_PATTERN.test(trimmed)) {
      return { valid: false, error: 'Format email admin tidak valid.' };
    }
    const { email, username } = formatAdminAccountLoginLabel(trimmed, domain);
    return { valid: true, email, username };
  }

  if (!USERNAME_PATTERN.test(trimmed)) {
    return {
      valid: false,
      error:
        'Username harus 3–40 karakter (huruf kecil, angka, titik, garis bawah, atau tanda hubung).',
    };
  }

  return {
    valid: true,
    email: `${trimmed}@${domain.toLowerCase()}`,
    username: trimmed,
  };
}
