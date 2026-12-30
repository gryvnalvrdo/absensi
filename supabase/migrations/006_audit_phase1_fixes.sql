-- =============================================================================
-- Migrasi 006: Perbaikan Teknis, Performa, dan Konsistensi dari Audit Tahap 4
-- Catatan: Jalankan file ini secara idempoten di Supabase SQL Editor.
-- =============================================================================

BEGIN;

-- 1. Samakan deklarasi Storage bucket app-config (128 KB, private, JSON only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('app-config', 'app-config', false, 131072, ARRAY['application/json'])
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = GREATEST(COALESCE(storage.buckets.file_size_limit, 0), 131072),
      allowed_mime_types = ARRAY['application/json'];

-- 2. Perbaiki fungsi RPC correct_attendance agar override_time ikut menyetel check_out_status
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
    only_checkout := old_row.check_out_at IS NOT NULL AND old_row.check_in_photo_path IS NULL
      AND old_row.check_in_latitude IS NULL AND strpos(coalesce(old_row.anomaly_note,''),'[Tanpa Absen Masuk]') > 0;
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
          check_in_late_after,check_in_late_minutes)
        VALUES(member,day,(p_values->>'check_in_at')::timestamptz,'manual_admin',trim(p_reason),
          (p_values->>'check_in_late_after')::time,(p_values->>'check_in_late_minutes')::integer)
        RETURNING * INTO new_row;
      ELSE
        IF NOT only_checkout THEN RAISE EXCEPTION 'Already checked in' USING ERRCODE='40001'; END IF;
        UPDATE public.attendance_logs SET check_in_at=(p_values->>'check_in_at')::timestamptz,
          status='manual_admin',admin_note=trim(p_reason),anomaly_note=p_values->>'anomaly_note',
          check_in_late_after=(p_values->>'check_in_late_after')::time,
          check_in_late_minutes=(p_values->>'check_in_late_minutes')::integer
          WHERE id=p_log_id RETURNING * INTO new_row;
      END IF;
    WHEN 'override_time' THEN
      IF only_checkout THEN RAISE EXCEPTION 'No check-in to correct'; END IF;
      UPDATE public.attendance_logs SET
        check_in_at = (p_values->>'check_in_at')::timestamptz,
        check_out_at = (p_values->>'check_out_at')::timestamptz,
        check_out_status = CASE
          WHEN (p_values->>'check_out_at') IS NULL THEN NULL
          ELSE coalesce(old_row.check_out_status, 'manual_admin')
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
          check_out_distance_meters=NULL,check_out_device_hash=NULL,check_out_camera_label=NULL,check_out_user_agent=NULL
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

-- 3. Index pencarian nama (trigram), index pulse (updated_at), index log_id koreksi, & hapus index redundan
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_employees_full_name_trgm ON public.employees USING gin (full_name gin_trgm_ops);
DROP INDEX IF EXISTS public.idx_attendance_employee_date;
CREATE INDEX IF NOT EXISTS idx_attendance_logs_date_updated_at ON public.attendance_logs (attendance_date, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_employees_updated_at ON public.employees (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_corrections_log_id ON public.attendance_corrections (log_id);
CREATE INDEX IF NOT EXISTS idx_attendance_corrections_recorded_at ON public.attendance_corrections (recorded_at DESC);

-- Unique index nama anggota case-insensitive (dibuat otomatis hanya jika tidak ada duplikat historis)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.employees
    GROUP BY lower(trim(full_name))
    HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_lower_full_name
      ON public.employees (lower(trim(full_name)));
  ELSE
    RAISE NOTICE 'idx_employees_lower_full_name dilewati karena ada duplikat nama di public.employees.';
  END IF;
END $$;

-- 4. Pisahkan dual permissive policy pada public.admin_users agar hanya ada 1 policy SELECT
DROP POLICY IF EXISTS "admin_users_manage_admin" ON public.admin_users;
DROP POLICY IF EXISTS "admin_users_insert_admin" ON public.admin_users;
DROP POLICY IF EXISTS "admin_users_update_admin" ON public.admin_users;
DROP POLICY IF EXISTS "admin_users_delete_admin" ON public.admin_users;

CREATE POLICY "admin_users_insert_admin"
  ON public.admin_users
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

CREATE POLICY "admin_users_update_admin"
  ON public.admin_users
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

CREATE POLICY "admin_users_delete_admin"
  ON public.admin_users
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- 5. Naikkan kapasitas subscriber Web Push menjadi 1000
CREATE OR REPLACE FUNCTION public.notification_upsert_push_subscriber(
  p_endpoint text, p_p256dh text, p_auth text, p_employee_id uuid, p_employee_name text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  PERFORM private.require_notification_push_cutover(true);
  INSERT INTO private.notification_push_subscriptions(endpoint, p256dh, auth, employee_id, employee_name)
    VALUES (p_endpoint, p_p256dh, p_auth, p_employee_id, p_employee_name)
    ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
      employee_id = excluded.employee_id, employee_name = excluded.employee_name,
      updated_at = clock_timestamp(), revision = gen_random_uuid();
  SELECT count(*) INTO n FROM private.notification_push_subscriptions;
  IF n > 1000 THEN RAISE EXCEPTION 'Push subscription capacity reached'; END IF;
  RETURN n;
END; $$;

COMMIT;
