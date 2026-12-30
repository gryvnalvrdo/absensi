-- =============================================================================
-- Migrasi 007 (Gelombang 2): Penempatan Kantor Tetap per Anggota
-- Catatan: Jalankan file ini secara idempoten di Supabase SQL Editor.
-- Aplikasi tetap berjalan aman meskipun kolom ini belum ditambahkan.
-- =============================================================================

BEGIN;

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS office_id text NULL;

CREATE INDEX IF NOT EXISTS idx_employees_office_id
  ON public.employees (office_id)
  WHERE office_id IS NOT NULL;

COMMIT;
