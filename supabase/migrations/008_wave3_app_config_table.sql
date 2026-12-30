-- Migrasi Gelombang 3 (TEK-01):
-- Menyimpan konfigurasi aplikasi (attendance-policy, telegram-config) di tabel
-- PostgreSQL ber-transaksi ACID + optimistic locking (version CAS), menggantikan
-- ketergantungan utama pada Storage JSON `app-config`.
--
-- Aman dijalankan kapan saja (idempoten). Kode aplikasi tetap kompatibel
-- sebelum migrasi ini dijalankan, dan pada pembacaan pertama setelah migrasi
-- dijalankan akan menyalin konfigurasi lama dari bucket `app-config` secara
-- otomatis tanpa kehilangan data produksi.
--
-- Catatan kompatibilitas `public.app_settings`:
-- Kolom lama pada `public.app_settings` dibiarkan tetap utuh untuk menjaga
-- kompatibilitas zero-downtime saat deploy, sementara kode aplikasi hanya
-- membaca kolom aktif (`id`, `office_name`, `timezone`, `updated_at`).

CREATE TABLE IF NOT EXISTS public.app_config_documents (
  key text PRIMARY KEY CHECK (key ~ '^[a-z0-9._-]+$' AND length(key) <= 80),
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.app_config_documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.app_config_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.app_config_documents TO service_role;

CREATE OR REPLACE FUNCTION public.save_app_config_document(
  p_key text,
  p_data jsonb,
  p_expected_version bigint DEFAULT NULL
)
RETURNS TABLE(version bigint, updated_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_current_version bigint;
  v_new_version bigint;
BEGIN
  IF p_key IS NULL OR p_key !~ '^[a-z0-9._-]+$' OR length(p_key) > 80 THEN
    RAISE EXCEPTION 'Invalid config document key'
      USING ERRCODE = '22023';
  END IF;

  IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' THEN
    RAISE EXCEPTION 'Config document payload must be a JSON object'
      USING ERRCODE = '22023';
  END IF;

  SELECT d.version
    INTO v_current_version
    FROM public.app_config_documents AS d
   WHERE d.key = p_key
     FOR UPDATE;

  IF NOT FOUND THEN
    IF p_expected_version IS NOT NULL AND p_expected_version <> 0 THEN
      RAISE EXCEPTION 'Config version conflict'
        USING ERRCODE = '40001';
    END IF;

    INSERT INTO public.app_config_documents (key, data, version, updated_at)
    VALUES (p_key, p_data, 1, v_now)
    ON CONFLICT (key) DO NOTHING
    RETURNING public.app_config_documents.version INTO v_new_version;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Config version conflict'
        USING ERRCODE = '40001';
    END IF;

    RETURN QUERY SELECT v_new_version, v_now;
    RETURN;
  END IF;

  IF p_expected_version IS NOT NULL AND v_current_version <> p_expected_version THEN
    RAISE EXCEPTION 'Config version conflict'
      USING ERRCODE = '40001';
  END IF;

  v_new_version := v_current_version + 1;

  UPDATE public.app_config_documents
     SET data = p_data,
         version = v_new_version,
         updated_at = v_now
   WHERE public.app_config_documents.key = p_key;

  RETURN QUERY SELECT v_new_version, v_now;
END;
$$;

REVOKE ALL ON FUNCTION public.save_app_config_document(text, jsonb, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_app_config_document(text, jsonb, bigint) TO service_role;
