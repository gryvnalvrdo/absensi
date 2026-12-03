-- =============================================================================
-- Skema Awal Web Absensi Live Kamera & Geofencing (Absen Masuk + Absen Pulang)
-- Jalankan file ini di Supabase SQL Editor (Dashboard Supabase -> SQL Editor)
-- =============================================================================

-- 0. Schema private untuk fungsi keamanan internal (tidak diekspos ke Data API)
CREATE SCHEMA IF NOT EXISTS private;

-- 1. Daftar Admin yang berhak mengakses Dashboard (/admin)
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Data Master Anggota / Karyawan
CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  position TEXT NOT NULL, -- Jabatan
  pin_hash TEXT,          -- Opsional (scrypt salt:hash), aktif jika app_settings.require_pin = true
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Pengaturan Aplikasi (Single Row Configuration)
CREATE TABLE IF NOT EXISTS public.app_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  office_name TEXT NOT NULL DEFAULT 'Lokasi Utama',
  office_lat DOUBLE PRECISION NOT NULL DEFAULT -5.147665,
  office_lng DOUBLE PRECISION NOT NULL DEFAULT 119.432732,
  radius_meters INTEGER NOT NULL DEFAULT 100 CHECK (radius_meters > 0),
  -- Jadwal Absen Masuk
  open_time TIME NOT NULL DEFAULT '06:00:00',
  work_start_time TIME NOT NULL DEFAULT '08:00:00',
  late_tolerance_minutes INTEGER NOT NULL DEFAULT 15 CHECK (late_tolerance_minutes >= 0),
  -- Jadwal Absen Pulang
  checkout_open_time TIME NOT NULL DEFAULT '12:00:00',
  work_end_time TIME NOT NULL DEFAULT '17:00:00',
  close_time TIME NOT NULL DEFAULT '21:00:00',
  min_checkout_minutes INTEGER NOT NULL DEFAULT 15 CHECK (min_checkout_minutes >= 0),
  -- Umum
  timezone TEXT NOT NULL DEFAULT 'Asia/Makassar',
  require_pin BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Token Sesi Kamera Live Sekali Pakai (Anti-Replay, berlaku 60 detik)
CREATE TABLE IF NOT EXISTS public.attendance_sessions (
  token UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL CHECK (action_type IN ('check_in', 'check_out')),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Log Absensi Harian (1 baris per Anggota per Hari: Masuk + Pulang)
CREATE TABLE IF NOT EXISTS public.attendance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  attendance_date DATE NOT NULL, -- Dihitung oleh server sesuai timezone di app_settings
  -- Data Absen Masuk
  check_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  check_in_photo_path TEXT,
  status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'late', 'excused', 'sick', 'manual_admin')),
  check_in_latitude DOUBLE PRECISION,
  check_in_longitude DOUBLE PRECISION,
  check_in_gps_accuracy DOUBLE PRECISION,
  check_in_distance_meters DOUBLE PRECISION,
  check_in_device_hash TEXT,
  check_in_camera_label TEXT,
  check_in_user_agent TEXT,
  -- Data Absen Pulang (NULL sampai anggota melakukan absen pulang)
  check_out_at TIMESTAMPTZ,
  check_out_photo_path TEXT,
  check_out_status TEXT CHECK (check_out_status IN ('on_time', 'early_leave', 'manual_admin')),
  check_out_latitude DOUBLE PRECISION,
  check_out_longitude DOUBLE PRECISION,
  check_out_gps_accuracy DOUBLE PRECISION,
  check_out_distance_meters DOUBLE PRECISION,
  check_out_device_hash TEXT,
  check_out_camera_label TEXT,
  check_out_user_agent TEXT,
  -- Catatan Anomali & Admin
  anomaly_note TEXT,
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT unique_daily_attendance UNIQUE (employee_id, attendance_date)
);

-- =============================================================================
-- Indexes (termasuk FK index & lookup Dashboard Admin)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_employees_active_name ON public.employees (is_active, full_name);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON public.attendance_logs (attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_employee_date ON public.attendance_logs (employee_id, attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_check_in_device_date ON public.attendance_logs (check_in_device_hash, attendance_date);
CREATE INDEX IF NOT EXISTS idx_attendance_check_out_device_date ON public.attendance_logs (check_out_device_hash, attendance_date);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON public.attendance_sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_employee_id ON public.attendance_sessions (employee_id);

-- =============================================================================
-- Trigger updated_at otomatis
-- =============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_employees_updated_at ON public.employees;
CREATE TRIGGER trg_employees_updated_at
  BEFORE UPDATE ON public.employees
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_app_settings_updated_at ON public.app_settings;
CREATE TRIGGER trg_app_settings_updated_at
  BEFORE UPDATE ON public.app_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_attendance_logs_updated_at ON public.attendance_logs;
CREATE TRIGGER trg_attendance_logs_updated_at
  BEFORE UPDATE ON public.attendance_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- Fungsi Helper Keamanan & Row Level Security (RLS)
-- =============================================================================
CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = (SELECT auth.uid())
  );
$$;

GRANT USAGE ON SCHEMA private TO authenticated;
REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_logs ENABLE ROW LEVEL SECURITY;

-- Policy admin_users
DROP POLICY IF EXISTS "admin_users_select_self_or_admin" ON public.admin_users;
CREATE POLICY "admin_users_select_self_or_admin"
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS "admin_users_manage_admin" ON public.admin_users;
CREATE POLICY "admin_users_manage_admin"
  ON public.admin_users
  FOR ALL
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

-- Policy employees
DROP POLICY IF EXISTS "employees_admin_all" ON public.employees;
CREATE POLICY "employees_admin_all"
  ON public.employees
  FOR ALL
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

-- Policy app_settings
DROP POLICY IF EXISTS "app_settings_admin_all" ON public.app_settings;
CREATE POLICY "app_settings_admin_all"
  ON public.app_settings
  FOR ALL
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

-- Policy attendance_sessions
DROP POLICY IF EXISTS "attendance_sessions_admin_all" ON public.attendance_sessions;
CREATE POLICY "attendance_sessions_admin_all"
  ON public.attendance_sessions
  FOR ALL
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

-- Policy attendance_logs
DROP POLICY IF EXISTS "attendance_logs_admin_all" ON public.attendance_logs;
CREATE POLICY "attendance_logs_admin_all"
  ON public.attendance_logs
  FOR ALL
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

-- =============================================================================
-- Seed Pengaturan Default & Private Storage Bucket
-- =============================================================================
INSERT INTO public.app_settings (
  id,
  office_name,
  office_lat,
  office_lng,
  radius_meters,
  open_time,
  work_start_time,
  late_tolerance_minutes,
  checkout_open_time,
  work_end_time,
  close_time,
  min_checkout_minutes,
  timezone,
  require_pin
)
VALUES (
  1,
  'Lokasi Utama',
  -5.147665,
  119.432732,
  100,
  '06:00:00',
  '08:00:00',
  15,
  '12:00:00',
  '17:00:00',
  '21:00:00',
  15,
  'Asia/Makassar',
  FALSE
)
ON CONFLICT (id) DO NOTHING;

-- Bucket privat untuk menyimpan bukti foto live absen masuk & absen pulang (maks 500 KB)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('attendance-photos', 'attendance-photos', false, 524288, ARRAY['image/webp', 'image/jpeg'])
ON CONFLICT (id) DO NOTHING;
