/*
# Admin plan controls for the AI Shorts Editor

1. Purpose
- Admins need to change a user's Shorts plan (Free/Pro/VIP), which auto-sets the
  monthly generation limit (3/30/100), resets usage, and refreshes the reset date.
- Admins also need a one-click "reset monthly usage" action.
- The `profiles` table has owner-only UPDATE RLS, so admins cannot do this from
  the browser directly; these SECURITY DEFINER functions perform the change
  server-side after verifying the caller is an admin.

2. New Functions
- `admin_set_shorts_plan(p_user_id uuid, p_plan text)` — sets membership_tier,
  generation_limit (free=3, pro=30, vip=100), resets generations_used to 0 and
  sets limit_reset_at to now + 1 month. Raises 'admin_only' for non-admins and
  'invalid_plan' for plans other than free/pro/vip.
- `admin_reset_shorts_usage(p_user_id uuid)` — sets generations_used to 0.
  Raises 'admin_only' for non-admins.

3. Security
- Both functions are SECURITY DEFINER with a locked search_path.
- EXECUTE revoked from PUBLIC and anon; granted to authenticated only.
- The admin role check happens inside the function body (profiles.role='admin'),
  so a non-admin caller gets a clear SQL error instead of silent success.
- Affects only the four Shorts editor columns; balances/roles are untouched.
*/

CREATE OR REPLACE FUNCTION admin_set_shorts_plan(p_user_id uuid, p_plan text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'admin_only';
  END IF;

  v_limit := CASE p_plan
    WHEN 'free' THEN 3
    WHEN 'pro' THEN 30
    WHEN 'vip' THEN 100
    ELSE NULL
  END;

  IF v_limit IS NULL THEN
    RAISE EXCEPTION 'invalid_plan';
  END IF;

  UPDATE profiles
  SET membership_tier = p_plan,
      generation_limit = v_limit,
      generations_used = 0,
      limit_reset_at = now() + interval '1 month'
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION admin_reset_shorts_usage(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'admin_only';
  END IF;

  UPDATE profiles SET generations_used = 0 WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_shorts_plan(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION admin_reset_shorts_usage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_set_shorts_plan(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_reset_shorts_usage(uuid) TO authenticated;