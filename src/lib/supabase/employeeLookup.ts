import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

export interface MatchedEmployeeRow {
  id: string;
  full_name: string;
  position: string;
  is_active: boolean;
  pin_hash: string | null;
}

export function normalizePersonText(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Mencari anggota berdasarkan nama yang sudah dinormalisasi (case-insensitive & bebas spasi ganda)
 * tanpa risiko wildcard injection dari LIKE/ILIKE.
 */
export async function findEmployeeByNormalizedName(
  adminClient: SupabaseClient,
  rawName: string
): Promise<{ data: MatchedEmployeeRow | null; error: Error | null }> {
  const normalizedTarget = normalizePersonText(rawName).toLowerCase();
  if (!normalizedTarget) {
    return { data: null, error: null };
  }

  const escaped = escapeIlikePattern(normalizePersonText(rawName));
  const { data, error } = await adminClient
    .from('employees')
    .select('id, full_name, position, is_active, pin_hash')
    .ilike('full_name', escaped)
    .limit(10);

  if (error) {
    return { data: null, error: new Error(error.message) };
  }

  const rows = (data ?? []) as MatchedEmployeeRow[];
  const exactMatch = rows.find(
    (row) => normalizePersonText(row.full_name).toLowerCase() === normalizedTarget
  );

  return { data: exactMatch ?? null, error: null };
}
