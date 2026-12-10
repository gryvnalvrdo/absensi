-- Owner regression test for a DISPOSABLE database with 005 applied, BEFORE
-- cutover. No Storage or provider required. psql -v ON_ERROR_STOP=1 -f ...
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
DO $$
DECLARE
  ep text := 'https://fcm.googleapis.com/fcm/send/test';
  snapshot jsonb;
  revision_before uuid;
  imported integer;
  rejected boolean := false;
  k text := repeat('a',64);
  claim uuid;
  next_claim uuid;
BEGIN
  ASSERT NOT has_function_privilege('authenticated','public.notification_list_push_subscribers()', 'EXECUTE');
  ASSERT NOT has_function_privilege('anon','public.notification_claim_delivery(date,text,text,uuid)', 'EXECUTE');
  ASSERT NOT has_function_privilege('service_role','private.import_notification_push_subscriptions(jsonb,integer)', 'EXECUTE');
  ASSERT has_function_privilege('service_role','public.notification_upsert_push_subscriber(text,text,text,uuid,text)', 'EXECUTE');

  BEGIN
    PERFORM public.notification_upsert_push_subscriber(ep, 'testp256dh', 'testauth', NULL, NULL);
  EXCEPTION WHEN raise_exception THEN
    rejected := SQLERRM = 'Owner push subscription import required';
  END;
  ASSERT rejected, 'unimported store must not accept registrations';
  snapshot := jsonb_build_object('subscribers', jsonb_build_array(jsonb_build_object(
    'endpoint',ep, 'keys', jsonb_build_object('p256dh','testp256dh','auth','testauth'),
    'employeeId',NULL, 'employeeName',NULL, 'createdAt','2026-01-01T00:00:00Z', 'updatedAt','2026-02-01T00:00:00Z')));
  BEGIN
    PERFORM private.import_notification_push_subscriptions(
      jsonb_build_object('subscribers', (snapshot->'subscribers') || (snapshot->'subscribers')), 2);
    RAISE EXCEPTION 'Duplicate snapshot unexpectedly accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  ASSERT NOT EXISTS (SELECT FROM private.notification_push_subscriptions);
  ASSERT (SELECT imported_count IS NULL FROM private.notification_push_cutover);
  imported := private.import_notification_push_subscriptions(snapshot, 1);
  ASSERT imported = 1;
  ASSERT public.notification_upsert_push_subscriber(ep || '2', 'testp256dh', 'testauth', NULL, NULL) = 2;
  SELECT revision INTO STRICT revision_before FROM public.notification_list_push_subscribers() WHERE endpoint = ep;
  ASSERT public.notification_upsert_push_subscriber(ep, 'updatedp256dh', 'testauth', NULL, 'New') = 2;
  ASSERT public.notification_remove_push_subscriber(ep, revision_before)->>'removed' = '0';
  ASSERT (SELECT p256dh = 'updatedp256dh' AND employee_name = 'New' FROM public.notification_list_push_subscribers() WHERE endpoint = ep);
  ASSERT public.notification_remove_push_subscriber(ep, NULL)->>'totalSubscribers' = '1';

  claim := gen_random_uuid();
  ASSERT public.notification_claim_delivery('2026-12-01', 'push_morning', k, claim) = 'acquired';
  ASSERT public.notification_claim_delivery('2026-12-01', 'push_morning', k, gen_random_uuid()) = 'in_progress';
  ASSERT public.notification_finish_delivery(claim, 'failed', 60);
  ASSERT public.notification_claim_delivery('2026-12-01', 'push_morning', k, gen_random_uuid()) = 'failed';
  FOR attempt IN 2..3 LOOP
    UPDATE private.notification_deliveries SET retry_at = clock_timestamp() WHERE claim_token = claim;
    next_claim := gen_random_uuid();
    ASSERT public.notification_claim_delivery('2026-12-01', 'push_morning', k, next_claim) = 'acquired';
    ASSERT NOT public.notification_finish_delivery(claim, 'sent', 0), 'stale worker completed a later attempt';
    claim := next_claim;
    ASSERT public.notification_finish_delivery(claim, 'failed', 60);
  END LOOP;
  UPDATE private.notification_deliveries SET retry_at = clock_timestamp() WHERE claim_token = claim;
  ASSERT public.notification_claim_delivery('2026-12-01', 'push_morning', k, gen_random_uuid()) = 'failed';
  ASSERT (SELECT attempts = 3 FROM private.notification_deliveries WHERE claim_token = claim);

  claim := gen_random_uuid();
  ASSERT public.notification_claim_delivery('2026-12-01', 'push_evening', k, claim) = 'acquired';
  ASSERT public.notification_finish_delivery(claim, 'sent', 0);
  ASSERT public.notification_claim_delivery('2026-12-01', 'push_evening', k, gen_random_uuid()) = 'sent';
  claim := gen_random_uuid();
  ASSERT public.notification_claim_delivery('2026-12-02', 'push_evening', k, claim) = 'acquired';
  UPDATE private.notification_deliveries SET updated_at = clock_timestamp() - interval '1 day' WHERE claim_token = claim;
  ASSERT public.notification_claim_delivery('2026-12-02', 'push_evening', k, gen_random_uuid()) = 'unknown';
  ASSERT public.notification_finish_delivery(claim, 'unknown', 0);
  ASSERT public.notification_claim_delivery('2026-12-02', 'push_evening', k, gen_random_uuid()) = 'unknown';
END;
$$;
ROLLBACK;
