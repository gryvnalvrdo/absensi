import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { OfficeLocation } from '@/lib/attendance/policyConfig';
import {
  resolveOfficeForLog,
  type ResolvedLogOffice,
} from '@/lib/geo/geofence';
import { fetchAllRows } from '@/lib/supabase/pagination';

export interface EmployeeOfficeHistoryRow {
  employee_id: string;
  attendance_date?: string;
  check_in_latitude: number | null;
  check_in_longitude: number | null;
  check_out_latitude: number | null;
  check_out_longitude: number | null;
}

function isMissingLatestOfficeRpcError(error: {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
} | null): boolean {
  if (!error) return false;
  if (error.code === '42883' || error.code === 'PGRST202') return true;
  const hay = `${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`.toLowerCase();
  return (
    hay.includes('get_latest_employee_office_coords') &&
    (hay.includes('could not find') ||
      hay.includes('does not exist') ||
      hay.includes('not found'))
  );
}

/**
 * Mengambil koordinat absensi terbaru per karyawan dalam rentang tanggal tertentu.
 * Memakai RPC `get_latest_employee_office_coords` (migrasi 009) bila tersedia,
 * dan otomatis fallback ke paginasi penuh tanpa pemotongan `.limit(2000)`.
 */
export async function fetchLatestEmployeeOfficeRows(
  adminClient: SupabaseClient,
  fromDate: string,
  toDate: string
): Promise<{ rows: EmployeeOfficeHistoryRow[]; error: Error | null }> {
  const rpcResult = await adminClient.rpc('get_latest_employee_office_coords', {
    p_from_date: fromDate,
    p_to_date: toDate,
  });

  if (!rpcResult.error && Array.isArray(rpcResult.data)) {
    return {
      rows: rpcResult.data as EmployeeOfficeHistoryRow[],
      error: null,
    };
  }

  if (rpcResult.error && !isMissingLatestOfficeRpcError(rpcResult.error)) {
    console.warn(
      '[employeeOfficeHistory] RPC fallback:',
      rpcResult.error.message
    );
  }

  const paged = await fetchAllRows<EmployeeOfficeHistoryRow>((from, to) =>
    adminClient
      .from('attendance_logs')
      .select(
        'employee_id, attendance_date, check_in_latitude, check_in_longitude, check_out_latitude, check_out_longitude'
      )
      .gte('attendance_date', fromDate)
      .lte('attendance_date', toDate)
      .or('check_in_latitude.not.is.null,check_out_latitude.not.is.null')
      .order('attendance_date', { ascending: false })
      .order('updated_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to)
  );

  if (paged.error) {
    return {
      rows: [],
      error: new Error(paged.error.message || 'Gagal memuat riwayat lokasi.'),
    };
  }

  return { rows: paged.data, error: null };
}

export async function fetchLatestEmployeeOffices(
  adminClient: SupabaseClient,
  fromDate: string,
  toDate: string,
  officeLocations: OfficeLocation[]
): Promise<{ officesByEmpId: Map<string, ResolvedLogOffice>; error: Error | null }> {
  const { rows, error } = await fetchLatestEmployeeOfficeRows(
    adminClient,
    fromDate,
    toDate
  );
  const officesByEmpId = new Map<string, ResolvedLogOffice>();

  for (const row of rows) {
    if (officesByEmpId.has(row.employee_id)) continue;
    const resolved = resolveOfficeForLog(row, officeLocations);
    if (resolved) {
      officesByEmpId.set(row.employee_id, resolved);
    }
  }

  return { officesByEmpId, error };
}
