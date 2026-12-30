-- =============================================================================
-- Migrasi 009: Perbaikan Audit Fase 1–3 (Kompatibel Zero-Downtime)
-- Cakupan: BUG-07, TEK-02, TEK-03, TEK-04
-- Catatan: Jalankan file ini secara idempoten di Supabase SQL Editor.
-- Kode aplikasi tetap berjalan aman sebelum maupun sesudah skrip ini dijalankan.
-- =============================================================================

BEGIN;

-- 1. Kolom eksplisit penanda Pulang Saja tanpa Absen Masuk (TEK-03)
ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS is_check_out_only boolean NOT NULL DEFAULT false;

UPDATE public.attendance_logs
   SET is_check_out_only = true
 WHERE is_check_out_only = false
   AND check_out_at IS NOT NULL
   AND check_in_photo_path IS NULL
   AND check_in_latitude IS NULL
   AND strpos(coalesce(anomaly_note, ''), '[Tanpa Absen Masuk]') > 0;

-- 2. Index parsial & RPC hemat-query untuk riwayat kantor terakhir per anggota (TEK-02)
CREATE INDEX IF NOT EXISTS idx_attendance_logs_emp_date_coords
  ON public.attendance_logs (employee_id, attendance_date DESC, updated_at DESC)
  WHERE check_in_latitude IS NOT NULL OR check_out_latitude IS NOT NULL;

CREATE OR REPLACE FUNCTION public.get_latest_employee_office_coords(
  p_from_date date,
  p_to_date date
)
RETURNS TABLE(
  employee_id uuid,
  attendance_date date,
  check_in_latitude double precision,
  check_in_longitude double precision,
  check_out_latitude double precision,
  check_out_longitude double precision
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT ON (l.employee_id)
    l.employee_id,
    l.attendance_date,
    l.check_in_latitude,
    l.check_in_longitude,
    l.check_out_latitude,
    l.check_out_longitude
  FROM public.attendance_logs AS l
  WHERE l.attendance_date >= p_from_date
    AND l.attendance_date <= p_to_date
    AND (l.check_in_latitude IS NOT NULL OR l.check_out_latitude IS NOT NULL)
  ORDER BY l.employee_id, l.attendance_date DESC, l.updated_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_latest_employee_office_coords(date, date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_latest_employee_office_coords(date, date)
  TO service_role;

-- 3. Perbarui RPC correct_attendance agar override_time memperbarui check_out_status (BUG-07 + TEK-03)
CREATE OR REPLACE FUNCTION public.correct_attendance(
  p_action text, p_actor uuid, p_reason text, p_log_id uuid,
  p_version timestamptz, p_values jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  old_row public.attendance_logs;
  new_row public.attendance_logs;
  only_checkout boolean;
  event_log uuid;
  member uuid;
  day date;
BEGIN
  IF NOT EXISTS (SELECT FROM public.admin_users WHERE user_id = p_actor)
     OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 300
     OR p_action IS NULL OR p_action NOT IN ('manual_checkin','override_time','reset_checkout') THEN
    RAISE EXCEPTION 'Invalid correction';
  END IF;
  IF p_log_id IS NOT NULL THEN
    SELECT * INTO old_row FROM public.attendance_logs WHERE id = p_log_id FOR UPDATE;
    IF NOT FOUND OR old_row.updated_at IS DISTINCT FROM p_version THEN
      RAISE EXCEPTION 'Attendance changed' USING ERRCODE = '40001';
    END IF;
    member := old_row.employee_id;
    day := old_row.attendance_date;
    only_checkout := coalesce(old_row.is_check_out_only, false) OR (
      old_row.check_out_at IS NOT NULL
      AND old_row.check_in_photo_path IS NULL
      AND old_row.check_in_latitude IS NULL
      AND strpos(coalesce(old_row.anomaly_note,''),'[Tanpa Absen Masuk]') > 0
    );
  ELSIF p_action <> 'manual_checkin' OR p_version IS NOT NULL THEN
    RAISE EXCEPTION 'Missing attendance record';
  END IF;

  CASE p_action
    WHEN 'manual_checkin' THEN
      IF p_log_id IS NULL THEN
        member := (p_values->>'employee_id')::uuid;
        day := (p_values->>'attendance_date')::date;
      END IF;
      PERFORM FROM public.employees WHERE id = member AND is_active FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Employee not active'; END IF;
      IF p_log_id IS NULL THEN
        INSERT INTO public.attendance_logs(employee_id,attendance_date,check_in_at,status,admin_note,
          check_in_late_after,check_in_late_minutes,is_check_out_only)
        VALUES(member,day,(p_values->>'check_in_at')::timestamptz,'manual_admin',trim(p_reason),
          (p_values->>'check_in_late_after')::time,(p_values->>'check_in_late_minutes')::integer,false)
        RETURNING * INTO new_row;
      ELSE
        IF NOT only_checkout THEN RAISE EXCEPTION 'Already checked in' USING ERRCODE='40001'; END IF;
        UPDATE public.attendance_logs SET check_in_at=(p_values->>'check_in_at')::timestamptz,
          status='manual_admin',admin_note=trim(p_reason),anomaly_note=p_values->>'anomaly_note',
          check_in_late_after=(p_values->>'check_in_late_after')::time,
          check_in_late_minutes=(p_values->>'check_in_late_minutes')::integer,
          is_check_out_only=false
          WHERE id=p_log_id RETURNING * INTO new_row;
      END IF;
    WHEN 'override_time' THEN
      IF only_checkout THEN RAISE EXCEPTION 'No check-in to correct'; END IF;
      UPDATE public.attendance_logs SET
        check_in_at = (p_values->>'check_in_at')::timestamptz,
        check_out_at = (p_values->>'check_out_at')::timestamptz,
        check_out_status = CASE
          WHEN (p_values->>'check_out_at') IS NULL THEN NULL
          ELSE coalesce(nullif(p_values->>'check_out_status', ''), old_row.check_out_status, 'manual_admin')
        END,
        status = p_values->>'status',
        check_in_late_minutes = (p_values->>'check_in_late_minutes')::integer,
        admin_note = p_values->>'admin_note'
        WHERE id = p_log_id RETURNING * INTO new_row;
    WHEN 'reset_checkout' THEN
      IF old_row.check_out_at IS NULL THEN RAISE EXCEPTION 'No checkout to reset' USING ERRCODE='40001'; END IF;
      IF old_row.check_out_photo_path IS NOT NULL THEN
        INSERT INTO public.attendance_photo_removals(path) VALUES(old_row.check_out_photo_path)
          ON CONFLICT DO NOTHING;
      END IF;
      IF only_checkout THEN
        DELETE FROM public.attendance_logs WHERE id=p_log_id;
      ELSE
        UPDATE public.attendance_logs SET check_out_at=NULL,check_out_photo_path=NULL,check_out_status=NULL,
          check_out_latitude=NULL,check_out_longitude=NULL,check_out_gps_accuracy=NULL,
          check_out_distance_meters=NULL,check_out_device_hash=NULL,check_out_camera_label=NULL,check_out_user_agent=NULL,
          is_check_out_only=false
          WHERE id=p_log_id RETURNING * INTO new_row;
      END IF;
  END CASE;
  event_log := coalesce(p_log_id,new_row.id);
  INSERT INTO public.attendance_corrections(actor_id,employee_id,attendance_date,log_id,action,reason,before_state,after_state)
    VALUES (p_actor,member,day,event_log,p_action,trim(p_reason),
      CASE WHEN old_row.id IS NOT NULL THEN private.correction_snapshot(old_row) END,
      CASE WHEN new_row.id IS NOT NULL THEN private.correction_snapshot(new_row) END);
  RETURN event_log;
END $$;

REVOKE ALL ON FUNCTION public.correct_attendance(text,uuid,text,uuid,timestamptz,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.correct_attendance(text,uuid,text,uuid,timestamptz,jsonb)
  TO service_role;

-- 4. Bersihkan employee_id yatim & tambahkan FK ON DELETE SET NULL pada push subscriptions (TEK-03)
UPDATE private.notification_push_subscriptions AS s
   SET employee_id = NULL
 WHERE s.employee_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.employees AS e WHERE e.id = s.employee_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_push_subscriptions_employee'
      AND conrelid = 'private.notification_push_subscriptions'::regclass
  ) THEN
    ALTER TABLE private.notification_push_subscriptions
      ADD CONSTRAINT fk_push_subscriptions_employee
      FOREIGN KEY (employee_id)
      REFERENCES public.employees(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- 5. Samakan batas Web Push ke 1000 pada tabel cutover dan fungsi impor (TEK-03)
DO $$
DECLARE
  c_name text;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'private.notification_push_cutover'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%imported_count%'
  LOOP
    EXECUTE format('ALTER TABLE private.notification_push_cutover DROP CONSTRAINT %I', c_name);
  END LOOP;

  ALTER TABLE private.notification_push_cutover
    ADD CONSTRAINT notification_push_cutover_imported_count_check
    CHECK (imported_count BETWEEN 0 AND 1000);
END $$;

CREATE OR REPLACE FUNCTION private.import_notification_push_subscriptions(doc jsonb, expected_count integer)
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE s jsonb;
BEGIN
  IF jsonb_typeof(doc->'subscribers') IS DISTINCT FROM 'array'
     OR expected_count IS NULL OR expected_count NOT BETWEEN 0 AND 1000
     OR jsonb_array_length(doc->'subscribers') <> expected_count THEN
    RAISE EXCEPTION 'Invalid subscription snapshot or count';
  END IF;
  UPDATE private.notification_push_cutover SET imported_count = expected_count
    WHERE singleton AND imported_count IS NULL;
  IF NOT FOUND OR EXISTS (SELECT FROM private.notification_push_subscriptions) THEN
    RAISE EXCEPTION 'Push cutover already performed or destination is not empty';
  END IF;
  FOR s IN SELECT value FROM jsonb_array_elements(doc->'subscribers') LOOP
    IF jsonb_typeof(s->'endpoint') IS DISTINCT FROM 'string'
       OR jsonb_typeof(s->'keys'->'p256dh') IS DISTINCT FROM 'string'
       OR jsonb_typeof(s->'keys'->'auth') IS DISTINCT FROM 'string'
       OR NOT (s ?& ARRAY['employeeId', 'employeeName', 'createdAt', 'updatedAt'])
       OR jsonb_typeof(s->'employeeName') NOT IN ('string','null') THEN
      RAISE EXCEPTION 'Invalid legacy subscription';
    END IF;
    INSERT INTO private.notification_push_subscriptions
      (endpoint, p256dh, auth, employee_id, employee_name, created_at, updated_at)
    VALUES (s->>'endpoint', s->'keys'->>'p256dh', s->'keys'->>'auth',
      (s->>'employeeId')::uuid, s->>'employeeName',
      (s->>'createdAt')::timestamptz, (s->>'updatedAt')::timestamptz);
  END LOOP;
  RETURN expected_count;
END; $$;

REVOKE ALL ON FUNCTION private.import_notification_push_subscriptions(jsonb,integer)
  FROM PUBLIC, anon, authenticated, service_role;

-- 6. Pindahkan pg_trgm ke skema extensions jika tersedia (TEK-03)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions')
     AND EXISTS (
       SELECT 1
       FROM pg_extension AS e
       JOIN pg_namespace AS n ON n.oid = e.extnamespace
       WHERE e.extname = 'pg_trgm'
         AND n.nspname = 'public'
     ) THEN
    ALTER EXTENSION pg_trgm SET SCHEMA extensions;
  END IF;
END $$;

-- 7. Hapus 2 indeks perangkat 1-HP yang tidak lagi terpakai (TEK-04)
-- Kolom check_in_device_hash & check_out_device_hash tetap dijaga untuk pemulihan sesi karyawan.
DROP INDEX IF EXISTS public.idx_attendance_check_in_device_date;
DROP INDEX IF EXISTS public.idx_attendance_check_out_device_date;

COMMIT;
