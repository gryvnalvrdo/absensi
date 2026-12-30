/** Meng-escape karakter wildcard LIKE/ILIKE agar query pencarian aman dari injeksi pola. */
export function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
