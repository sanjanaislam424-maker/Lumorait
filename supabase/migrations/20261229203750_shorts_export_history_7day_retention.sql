/*
# AI Shorts: 7-day auto-delete retention for export history

1. Modified Tables
- `shorts_export_history`: adds `expires_at` (timestamptz, NOT NULL, default
  `now() + interval '7 days'`) — the moment a row becomes eligible for
  automatic deletion. Existing rows are backfilled to `created_at + 7 days`
  so nothing is deleted earlier than its own retention window. An index on
  `expires_at` keeps the daily cleanup fast.

2. New Functions
- `shorts_cleanup_expired_exports()` (SECURITY DEFINER): deletes all rows
  whose `expires_at` is in the past and returns the number deleted.
  Exported MP4s are downloaded client-side and never stored in Supabase
  Storage, so row deletion fully frees the retained data.

3. Scheduled cleanup
- pg_cron job `shorts-cleanup-expired-exports` runs daily at 03:00 UTC and
  calls the cleanup function. Re-scheduling is idempotent (existing job of
  the same name is unscheduled first).

4. Security
- RLS on `shorts_export_history` is unchanged (owner-scoped).
- `shorts_cleanup_expired_exports` is a global cleanup meant for the server
  and the cron job only: EXECUTE is revoked from PUBLIC and anon, granted to
  service_role (used by the cleanup edge function). The pg_cron job runs as
  the postgres role and is not affected by the revoke.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'shorts_export_history' AND column_name = 'expires_at'
  ) THEN
    ALTER TABLE shorts_export_history
      ADD COLUMN expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days';
  END IF;
END $$;

UPDATE shorts_export_history
SET expires_at = created_at + interval '7 days'
WHERE expires_at < created_at + interval '7 days';

CREATE INDEX IF NOT EXISTS idx_shorts_export_history_expires_at
  ON shorts_export_history (expires_at);

CREATE OR REPLACE FUNCTION shorts_cleanup_expired_exports()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM shorts_export_history WHERE expires_at < now();
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION shorts_cleanup_expired_exports() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION shorts_cleanup_expired_exports() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'shorts-cleanup-expired-exports') THEN
    PERFORM cron.unschedule('shorts-cleanup-expired-exports');
  END IF;
  PERFORM cron.schedule(
    'shorts-cleanup-expired-exports',
    '0 3 * * *',
    $cmd$SELECT public.shorts_cleanup_expired_exports();$cmd$
  );
END $$;