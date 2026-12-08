import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isAllowedPersonName,
  normalizePersonText,
} from '@/lib/attendance/personName';

export {
  isAllowedPersonName,
  isEmployeePositionUnset,
  needsEmployeeFullNameInput,
  normalizePersonText,
  PERSON_NAME_RULE_MESSAGE,
  validateCompleteFullNameInput,
  validateEmployeePositionInput,
} from '@/lib/attendance/personName';

export interface MatchedEmployeeRow {
  id: string;
  full_name: string;
  position: string;
  is_active: boolean;
}

// Nama yang lolos isAllowedPersonName tidak memuat \ % _ * (wildcard
// LIKE/PostgREST); escape ini hanya lapisan tambahan.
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
  const normalized = normalizePersonText(rawName);
  if (!normalized || !isAllowedPersonName(normalized)) {
    return { data: null, error: null };
  }
  const normalizedTarget = normalized.toLowerCase();

  const escaped = escapeIlikePattern(normalized);
  const { data, error } = await adminClient
    .from('employees')
    .select('id, full_name, position, is_active')
    .ilike('full_name', escaped)
    .order('is_active', { ascending: false })
    .order('created_at', { ascending: true })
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
