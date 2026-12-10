BEGIN;

-- A correction survives deletion of the attendance row and the admin account.
CREATE TABLE public.attendance_corrections (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  attendance_date date NOT NULL,
  log_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('manual_checkin','override_time','reset_checkout')),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 300),
  before_state jsonb,
  after_state jsonb
);
CREATE INDEX ON public.attendance_corrections (employee_id, attendance_date, id);
ALTER TABLE public.attendance_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_corrections FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.attendance_corrections TO service_role;

-- Storage is not part of the SQL transaction. Queue the photo path even if
-- resetting checkout deletes the only attendance row that referred to it.
CREATE TABLE public.attendance_photo_removals (
  path text PRIMARY KEY,
  queued_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.attendance_photo_removals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_photo_removals FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, DELETE ON public.attendance_photo_removals TO service_role;

CREATE FUNCTION private.correction_snapshot(r public.attendance_logs)
RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT jsonb_build_object('check_in_at',r.check_in_at,'check_out_at',r.check_out_at,
    'status',r.status,'check_out_status',r.check_out_status,'admin_note',r.admin_note,
    'check_in_late_after',r.check_in_late_after,'check_in_late_minutes',r.check_in_late_minutes);
$$;
REVOKE ALL ON FUNCTION private.correction_snapshot(public.attendance_logs) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.correct_attendance(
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
      UPDATE public.attendance_logs SET check_in_at=(p_values->>'check_in_at')::timestamptz,
        check_out_at=(p_values->>'check_out_at')::timestamptz,status=p_values->>'status',
        check_in_late_minutes=(p_values->>'check_in_late_minutes')::integer,admin_note=p_values->>'admin_note'
        WHERE id=p_log_id RETURNING * INTO new_row;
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
REVOKE ALL ON FUNCTION public.correct_attendance(text,uuid,text,uuid,timestamptz,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.correct_attendance(text,uuid,text,uuid,timestamptz,jsonb) TO service_role;

-- Direct client writes would bypass the correction journal.
DROP POLICY IF EXISTS "attendance_logs_admin_all" ON public.attendance_logs;
CREATE POLICY attendance_logs_admin_read ON public.attendance_logs FOR SELECT TO authenticated
  USING ((SELECT private.is_admin()));
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.attendance_logs FROM anon, authenticated;
COMMIT;
