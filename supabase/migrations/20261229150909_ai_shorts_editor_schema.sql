/*
# AI Shorts Editor: profile fields + shared Gemini key pool

1. New Tables
- `shorts_api_keys` — shared Gemini API key pool for the AI Shorts Editor.
  - `id` (uuid, primary key)
  - `api_key` (text, not null) — the raw Gemini key; never exposed to non-admins.
  - `added_by_user_id` (uuid, references profiles) — submitter.
  - `added_by_email` (text)
  - `is_active` (boolean, default true)
  - `usage_count` (integer, default 0)
  - `last_used_at` (timestamptz, nullable)
  - `created_at` (timestamptz, default now)

2. Modified Tables
- `profiles`: added editor fields (idempotent DO block, no existing data touched):
  - `generations_used` (integer, default 0) — analyses used this cycle.
  - `generation_limit` (integer, default 3) — free=3, pro=30, vip=100.
  - `limit_reset_at` (timestamptz, default now()+1 month) — cycle boundary.
  - `editor_unlocked` (boolean, default false).

3. New Functions (SECURITY DEFINER)
- `shorts_touch_key(p_key_id uuid)` — called by the analyze edge function
  (service_role): marks a key used (last_used_at=now(), usage_count+1).
- `shorts_consume_generation(p_user_id uuid)` — atomic server-side gate:
  resets `generations_used` when the monthly cycle passed, then increments
  usage only if `editor_unlocked` and under `generation_limit`; raises
  `quota_exceeded` / `editor_locked` otherwise. Callable by service_role
  only — the client can never self-increment usage.

4. Security (RLS)
- `shorts_api_keys`:
  - RLS enabled.
  - INSERT: any authenticated user, WITH CHECK pins
    `added_by_user_id = auth.uid()`.
  - SELECT/UPDATE/DELETE: admins only (role='admin' via profiles).
  - Grants: INSERT/SELECT/UPDATE/DELETE to authenticated (rows gated by
    the admin policies); service_role full access for the edge function.
- Existing `profiles` policies untouched.

5. Notes
- Monthly cycle enforced inside `shorts_consume_generation` at analyze
  time.
- No destructive changes; idempotent.
*/

CREATE TABLE IF NOT EXISTS shorts_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  api_key text NOT NULL,
  added_by_user_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  added_by_email text,
  is_active boolean NOT NULL DEFAULT true,
  usage_count integer NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE shorts_api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "shorts_keys_insert_own" ON shorts_api_keys;
CREATE POLICY "shorts_keys_insert_own" ON shorts_api_keys
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = added_by_user_id);

DROP POLICY IF EXISTS "shorts_keys_select_admin" ON shorts_api_keys;
CREATE POLICY "shorts_keys_select_admin" ON shorts_api_keys
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));

DROP POLICY IF EXISTS "shorts_keys_update_admin" ON shorts_api_keys;
CREATE POLICY "shorts_keys_update_admin" ON shorts_api_keys
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));

DROP POLICY IF EXISTS "shorts_keys_delete_admin" ON shorts_api_keys;
CREATE POLICY "shorts_keys_delete_admin" ON shorts_api_keys
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='profiles' AND column_name='generations_used'
  ) THEN
    ALTER TABLE profiles
      ADD COLUMN generations_used integer NOT NULL DEFAULT 0,
      ADD COLUMN generation_limit integer NOT NULL DEFAULT 3,
      ADD COLUMN limit_reset_at timestamptz NOT NULL DEFAULT now() + interval '1 month',
      ADD COLUMN editor_unlocked boolean NOT NULL DEFAULT false;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION shorts_touch_key(p_key_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE shorts_api_keys
  SET last_used_at = now(), usage_count = usage_count + 1
  WHERE id = p_key_id;
$$;

CREATE OR REPLACE FUNCTION shorts_consume_generation(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row profiles%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found';
  END IF;

  IF v_row.limit_reset_at <= now() THEN
    v_row.generations_used := 0;
    v_row.limit_reset_at := now() + interval '1 month';
  END IF;

  IF NOT v_row.editor_unlocked THEN
    RAISE EXCEPTION 'editor_locked';
  END IF;

  IF v_row.generations_used >= v_row.generation_limit THEN
    RAISE EXCEPTION 'quota_exceeded';
  END IF;

  v_row.generations_used := v_row.generations_used + 1;
  UPDATE profiles
  SET generations_used = v_row.generations_used,
      limit_reset_at = v_row.limit_reset_at
  WHERE id = p_user_id;

  RETURN v_row.generations_used;
END;
$$;

REVOKE EXECUTE ON FUNCTION shorts_touch_key(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION shorts_touch_key(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION shorts_consume_generation(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION shorts_consume_generation(uuid) TO service_role;

GRANT INSERT ON shorts_api_keys TO authenticated;
GRANT SELECT, UPDATE, DELETE ON shorts_api_keys TO authenticated;
GRANT ALL ON shorts_api_keys TO service_role;