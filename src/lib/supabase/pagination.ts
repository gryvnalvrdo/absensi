import type { PostgrestError } from '@supabase/supabase-js';

const PAGE_SIZE = 1000;
const DEFAULT_MAX_ROWS = 50_000;

type PageResult<T> = { data: T[] | null; error: PostgrestError | null };

/**
 * Membaca semua baris secara bertahap dengan `.range()`. PostgREST membatasi
 * jumlah baris per respons (max-rows, default 1000 di Supabase), sehingga query
 * tanpa range bisa terpotong diam-diam ketika tabel bertambah besar.
 * Query pemanggil harus memiliki urutan yang deterministik.
 */
export async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
  maxRows = DEFAULT_MAX_ROWS
): Promise<{ data: T[]; error: PostgrestError | null }> {
  const rows: T[] = [];
  let from = 0;
  while (from < maxRows) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) {
      return { data: rows, error };
    }
    const page = data ?? [];
    if (page.length === 0) {
      break;
    }
    rows.push(...page);
    // Lanjut berdasarkan jumlah baris yang benar-benar diterima, karena
    // max-rows proyek bisa lebih kecil dari PAGE_SIZE.
    from += page.length;
  }
  return { data: rows, error: null };
}
