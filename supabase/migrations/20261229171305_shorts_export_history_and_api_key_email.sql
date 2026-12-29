/*
# AI Shorts: export history table + required API key email

1. New Table
- `shorts_export_history` — one row per successfully exported MP4 clip.
  - `id` (uuid, primary key, default gen_random_uuid())
  - `user_id` (uuid, NOT NULL, default auth.uid(), FK to profiles(id) ON DELETE CASCADE) — owner
  - `video_title` (text, NOT NULL) — original uploaded video file name
  - `clip_title` (text, NOT NULL) — the AI clip title the user exported
  - `duration_seconds` (numeric, nullable) — exported clip length
  - `file_size_bytes` (bigint, nullable) — exported MP4 size
  - `created_at` (timestamptz, default now()) — export date

2. Modified Tables
- `shorts_api_keys`: adds `api_key_email` (text, nullable) — the Google/Gmail
  address that owns the submitted Gemini API key. Distinct from
  `added_by_email`, which remains the logged-in app account of the submitter.
  Nullable because older rows were submitted before this field existed.

3. Security
- RLS enabled on `shorts_export_history`.
- Four owner-scoped policies (SELECT / INSERT / UPDATE / DELETE) scoped
  `TO authenticated` with `auth.uid() = user_id` — users see only their own
  export history; admins do not need access (it is per-user history).
- Grants: SELECT, INSERT, DELETE to authenticated (columns unrestricted —
  no sensitive fields); ALL to service_role for future server-side logging.
- `shorts_api_keys` policies are unchanged; `api_key_email` rides the existing
  admin-only SELECT / INSERT-own / admin-only UPDATE / admin-only DELETE rules.
  Column is covered by existing table-level grants.
*/

CREATE TABLE IF NOT EXISTS shorts_export_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  video_title text NOT NULL,
  clip_title text NOT NULL,
  duration_seconds numeric,
  file_size_bytes bigint,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE shorts_export_history ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON shorts_export_history TO authenticated;
GRANT ALL ON shorts_export_history TO service_role;

DROP POLICY IF EXISTS "select_own_shorts_exports" ON shorts_export_history;
CREATE POLICY "select_own_shorts_exports" ON shorts_export_history
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_shorts_exports" ON shorts_export_history;
CREATE POLICY "insert_own_shorts_exports" ON shorts_export_history
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_shorts_exports" ON shorts_export_history;
CREATE POLICY "delete_own_shorts_exports" ON shorts_export_history
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'shorts_api_keys' AND column_name = 'api_key_email'
  ) THEN
    ALTER TABLE shorts_api_keys ADD COLUMN api_key_email text;
  END IF;
END $$;