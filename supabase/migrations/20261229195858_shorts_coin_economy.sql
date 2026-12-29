/*
# Shorts coin economy: coin_transactions log + atomic spend RPCs

1. Overview
   Connects the AI Shorts Editor to the user's MAIN coin balance
   (`profiles.lumora_coins`, integer, default 0 — the existing app-wide coin
   column; no separate `coin_balance` column is needed). Two paid actions are
   supported, both debited atomically on the server so balances can never go
   negative and cannot be bypassed from the browser:
   - Extra video generation when the monthly quota (generations_used >=
     generation_limit, any plan: free/pro/vip) is exhausted: 1,000 coins.
   - Watermark removal on export ("lumorait" overlay skipped) for free/pro:
     300 coins. VIP never pays (client-side rule, exports clean).
   Coins are only spent when the caller explicitly invokes the RPC after a
   successful AI analysis — failures never deduct.

2. New Tables
   - `coin_transactions`
     - `id` (uuid, pk, default gen_random_uuid())
     - `user_id` (uuid, not null, default auth.uid(), FK -> profiles.id ON
       DELETE CASCADE) — owner of the transaction
     - `amount` (integer, not null) — coins debited (positive number; the
       direction is implied by `reason`)
     - `reason` (text, not null) — e.g. 'extra_video_generation' or
       'watermark_removal'
     - `balance_after` (integer, not null) — snapshot of lumora_coins right
       after the debit, for auditing
     - `created_at` (timestamptz, not null, default now())

3. New Functions (SECURITY DEFINER, atomic row-locked debits)
   - `shorts_spend_coins(p_user_id uuid, p_amount int, p_reason text)` → int
     Locks the profile row (FOR UPDATE), raises 'insufficient_coins' if
     lumora_coins < p_amount, debits, inserts a coin_transactions row, and
     returns the new balance. Called by edge functions with the service role.
   - `shorts_purchase_watermark_removal()` → jsonb
     Auth-aware wrapper: reads auth.uid(), requires >= 300 coins, debits
     300 with reason 'watermark_removal', returns
     { watermark_removed: true, balance } . Callable by `authenticated`
     directly from the browser (server-enforced; the client cannot forge it).

4. Security
   - RLS ENABLED on `coin_transactions`.
   - Policies (owner-scoped, TO authenticated): SELECT/INSERT own rows only;
     no UPDATE/DELETE (transactions are immutable — owner policy is
     SELECT-only plus insert own).
   - Grants: authenticated SELECT/INSERT on coin_transactions (columns as
     used); service_role SELECT/INSERT/UPDATE (edge functions debit profiles
     via the RPC and read the log).
   - EXECUTE on `shorts_spend_coins` revoked from PUBLIC/anon and granted to
     service_role only (edge functions call it with elevated privileges after
     their own auth checks). EXECUTE on `shorts_purchase_watermark_removal`
     revoked from PUBLIC/anon and granted to authenticated (user-facing).
   - profiles grants are unchanged: RPCs run as definer.

5. Notes
   - Idempotent: DROP FUNCTION IF EXISTS / DROP POLICY IF EXISTS before create.
   - No transaction control statements (Bolt wraps the migration).
   - Amounts are constants on the server (1000 / 300); the client cannot
     choose the price.
*/

CREATE TABLE IF NOT EXISTS coin_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  amount integer NOT NULL,
  reason text NOT NULL,
  balance_after integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE coin_transactions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT (user_id, amount, reason, balance_after) ON coin_transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON coin_transactions TO service_role;

DROP POLICY IF EXISTS "select_own_coin_transactions" ON coin_transactions;
CREATE POLICY "select_own_coin_transactions"
ON coin_transactions FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_coin_transactions" ON coin_transactions;
CREATE POLICY "insert_own_coin_transactions"
ON coin_transactions FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

-- Atomic coin debit used by edge functions (service role) after a successful
-- AI analysis. Row-locked so concurrent requests can never overdraw.
CREATE OR REPLACE FUNCTION shorts_spend_coins(p_user_id uuid, p_amount integer, p_reason text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_balance integer;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;

  SELECT lumora_coins INTO v_balance
  FROM profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found';
  END IF;

  IF v_balance < p_amount THEN
    RAISE EXCEPTION 'insufficient_coins';
  END IF;

  v_balance := v_balance - p_amount;

  UPDATE profiles
  SET lumora_coins = v_balance
  WHERE id = p_user_id;

  INSERT INTO coin_transactions (user_id, amount, reason, balance_after)
  VALUES (p_user_id, p_amount, p_reason, v_balance);

  RETURN v_balance;
END;
$$;

-- User-facing watermark-removal purchase: debits 300 coins atomically and
-- authorizes the client export to skip the "lumorait" overlay.
CREATE OR REPLACE FUNCTION shorts_purchase_watermark_removal()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_balance integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_signed_in';
  END IF;

  SELECT lumora_coins INTO v_balance
  FROM profiles
  WHERE id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found';
  END IF;

  IF v_balance < 300 THEN
    RAISE EXCEPTION 'insufficient_coins';
  END IF;

  v_balance := v_balance - 300;

  UPDATE profiles
  SET lumora_coins = v_balance
  WHERE id = v_uid;

  INSERT INTO coin_transactions (user_id, amount, reason, balance_after)
  VALUES (v_uid, 300, 'watermark_removal', v_balance);

  RETURN jsonb_build_object('watermarkRemoved', true, 'balance', v_balance);
END;
$$;

REVOKE EXECUTE ON FUNCTION shorts_spend_coins(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION shorts_spend_coins(uuid, integer, text) TO service_role;

REVOKE EXECUTE ON FUNCTION shorts_purchase_watermark_removal() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION shorts_purchase_watermark_removal() TO authenticated;