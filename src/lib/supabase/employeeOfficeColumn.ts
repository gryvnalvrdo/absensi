/**
 * Mendeteksi error Postgres / PostgREST ketika kolom `employees.office_id`
 * belum tersedia (sebelum migrasi `007_wave2_employee_office.sql` dijalankan).
 */
export function isMissingOfficeIdColumnError(
  error: { code?: string | null; message?: string | null; details?: string | null } | null | undefined
): boolean {
  if (!error) return false;
  const code = (error.code ?? '').trim();
  const message = `${error.message ?? ''} ${error.details ?? ''}`.toLowerCase();
  if (code === '42703' || code === 'PGRST204') {
    return message.includes('office_id');
  }
  return (
    message.includes('office_id') &&
    (message.includes('does not exist') ||
      message.includes('schema cache') ||
      message.includes('could not find'))
  );
}
