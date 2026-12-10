-- Deploy BEFORE the row-based dispatcher. Freeze legacy push writers (including
-- expiry pruning), old dispatch jobs and in-flight requests during cutover.
-- As database owner, securely download/backup the complete private Storage
-- object app-config/push-subscriptions.json, verify its count/contents, then
-- use a parameterized owner connection (the JSON contains bearer endpoints):
-- SELECT private.import_notification_push_subscriptions($1::jsonb, $2::integer);
-- $1 = exact document, $2 = expected subscription count. ONLY for a confirmed
-- fresh installation/absent object use {"subscribers":[]} and 0. Never turn
-- a failed read into []. No automatic import, fallback, dual writes or replay.
-- Keep the backup private and keep the existing VAPID pair. Resume just the
-- new dispatcher, preferably on the next local date (no per-recipient history
-- exists for the old sender). Do not roll back to the stale Storage writer.
-- The ledger covers only scheduled dispatch, not manual/admin sends. A
-- confirmed rejection gets at most 3 attempts total, only while still due and
-- eligible. A crash can strand an unsent message; do not auto-reset claims.
BEGIN;

CREATE TABLE private.notification_push_cutover (
  singleton boolean PRIMARY KEY CHECK (singleton),
  imported_count integer CHECK (imported_count BETWEEN 0 AND 100)
);
INSERT INTO private.notification_push_cutover VALUES (true, NULL);

CREATE TABLE private.notification_push_subscriptions (
  endpoint text PRIMARY KEY CHECK (endpoint ILIKE 'https://%' AND octet_length(endpoint) <= 2048),
  p256dh text NOT NULL CHECK (octet_length(p256dh) BETWEEN 10 AND 1024),
  auth text NOT NULL CHECK (octet_length(auth) BETWEEN 6 AND 1024),
  employee_id uuid,
  employee_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revision uuid NOT NULL DEFAULT gen_random_uuid()
);

CREATE FUNCTION private.import_notification_push_subscriptions(doc jsonb, expected_count integer)
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE s jsonb;
BEGIN
  IF jsonb_typeof(doc->'subscribers') IS DISTINCT FROM 'array'
     OR expected_count IS NULL OR expected_count NOT BETWEEN 0 AND 100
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
    -- No ON CONFLICT: duplicates, malformed values or mismatched count abort
    -- the entire import AND readiness transition, without changing the source.
    INSERT INTO private.notification_push_subscriptions
      (endpoint, p256dh, auth, employee_id, employee_name, created_at, updated_at)
    VALUES (s->>'endpoint', s->'keys'->>'p256dh', s->'keys'->>'auth',
      (s->>'employeeId')::uuid, s->>'employeeName',
      (s->>'createdAt')::timestamptz, (s->>'updatedAt')::timestamptz);
  END LOOP;
  RETURN expected_count;
END; $$;

CREATE FUNCTION private.require_notification_push_cutover(lock_writers boolean)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF lock_writers THEN
    -- Serialize capacity checks and mutations, never evict another subscriber.
    PERFORM FROM private.notification_push_cutover WHERE imported_count IS NOT NULL FOR UPDATE;
  ELSE
    PERFORM FROM private.notification_push_cutover WHERE imported_count IS NOT NULL;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Owner push subscription import required'; END IF;
END; $$;

CREATE FUNCTION public.notification_list_push_subscribers()
RETURNS TABLE(endpoint text, p256dh text, auth text, employee_id uuid, employee_name text,
              created_at timestamptz, updated_at timestamptz, revision uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.require_notification_push_cutover(false);
  RETURN QUERY SELECT s.endpoint, s.p256dh, s.auth, s.employee_id, s.employee_name,
    s.created_at, s.updated_at, s.revision FROM private.notification_push_subscriptions s ORDER BY s.endpoint;
END; $$;

CREATE FUNCTION public.notification_upsert_push_subscriber(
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
  IF n > 100 THEN RAISE EXCEPTION 'Push subscription capacity reached'; END IF;
  RETURN n;
END; $$;

CREATE FUNCTION public.notification_remove_push_subscriber(p_endpoint text, p_revision uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE removed integer;
BEGIN
  PERFORM private.require_notification_push_cutover(true);
  DELETE FROM private.notification_push_subscriptions WHERE endpoint = p_endpoint
    AND (p_revision IS NULL OR revision = p_revision);
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN jsonb_build_object('removed', removed, 'totalSubscribers',
    (SELECT count(*) FROM private.notification_push_subscriptions));
END; $$;

-- Delivery and database commit are not atomic. A claimed row is NEVER
-- recycled on timeout/crash: provider acceptance may have preceded the crash.
-- This favors a missed message over a duplicate; inspect old claims/unknown
-- outcomes manually. "sent" means provider acceptance, not device receipt.
CREATE TABLE private.notification_deliveries (
  delivery_date date NOT NULL,
  delivery_type text NOT NULL CHECK (delivery_type IN
    ('telegram_morning','telegram_evening','push_morning','push_evening')),
  recipient_hash text NOT NULL CHECK (recipient_hash ~ '^[0-9a-f]{64}$'),
  state text NOT NULL CHECK (state IN ('claimed','sent','failed','unknown')),
  attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 3),
  claim_token uuid NOT NULL UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  retry_at timestamptz,
  PRIMARY KEY (delivery_date, delivery_type, recipient_hash)
);

CREATE FUNCTION public.notification_claim_delivery(
  p_date date, p_type text, p_recipient_hash text, p_token uuid
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE previous text;
BEGIN
  INSERT INTO private.notification_deliveries AS d
    (delivery_date, delivery_type, recipient_hash, state, attempts, claim_token)
    VALUES (p_date, p_type, p_recipient_hash, 'claimed', 1, p_token)
    ON CONFLICT (delivery_date, delivery_type, recipient_hash) DO UPDATE
    SET state = 'claimed', attempts = d.attempts + 1, claim_token = excluded.claim_token,
        updated_at = clock_timestamp(), retry_at = NULL
    WHERE d.state = 'failed' AND d.claim_token <> p_token AND d.attempts < 3 AND d.retry_at <= clock_timestamp();
  IF FOUND THEN RETURN 'acquired'; END IF;
  SELECT CASE WHEN state = 'claimed' AND updated_at < clock_timestamp() - interval '15 minutes' THEN 'unknown'
              WHEN state = 'claimed' THEN 'in_progress' ELSE state END INTO STRICT previous
    FROM private.notification_deliveries
    WHERE delivery_date = p_date AND delivery_type = p_type AND recipient_hash = p_recipient_hash;
  RETURN previous;
END; $$;

CREATE FUNCTION public.notification_finish_delivery(p_token uuid, p_state text, p_retry_seconds integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('sent','failed','unknown') THEN
    RAISE EXCEPTION 'Invalid delivery outcome';
  END IF;
  UPDATE private.notification_deliveries SET state = p_state, updated_at = clock_timestamp(),
    retry_at = CASE WHEN p_state = 'failed' THEN
      clock_timestamp() + make_interval(secs => greatest(60, p_retry_seconds)) END
    WHERE claim_token = p_token AND state = 'claimed';
  RETURN FOUND;
END; $$;

ALTER TABLE private.notification_push_cutover ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.notification_push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.notification_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.notification_push_cutover, private.notification_push_subscriptions,
  private.notification_deliveries FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.import_notification_push_subscriptions(jsonb,integer),
  private.require_notification_push_cutover(boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.notification_list_push_subscribers(),
  public.notification_upsert_push_subscriber(text,text,text,uuid,text),
  public.notification_remove_push_subscriber(text,uuid),
  public.notification_claim_delivery(date,text,text,uuid),
  public.notification_finish_delivery(uuid,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_list_push_subscribers(),
  public.notification_upsert_push_subscriber(text,text,text,uuid,text),
  public.notification_remove_push_subscriber(text,uuid),
  public.notification_claim_delivery(date,text,text,uuid),
  public.notification_finish_delivery(uuid,text,integer) TO service_role;
COMMIT;
