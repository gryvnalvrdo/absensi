BEGIN;

-- A log or account creation date is not evidence that attendance was required.
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS required_start_date date;

-- No defaults or backfill: the policy in force for a legacy check-in is unknown.
ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS check_in_late_after time
    CHECK (extract(second from check_in_late_after) = 0 AND check_in_late_after < time '24:00'),
  ADD COLUMN IF NOT EXISTS check_in_late_minutes integer CHECK (check_in_late_minutes >= 0);

COMMIT;
