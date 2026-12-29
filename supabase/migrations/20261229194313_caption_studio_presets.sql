/*
# Caption Studio custom presets

1. Summary
Users of the AI Shorts Editor can save their customized Caption Studio
configuration (font, visual style, animation, colors, size, words-per-line,
position) as named presets and reuse them on future shorts.

2. New Tables
- `caption_studio_presets`
  - `id` (uuid, primary key, defaults to gen_random_uuid())
  - `user_id` (uuid, NOT NULL, defaults to the authenticated user, references
    profiles(id) ON DELETE CASCADE) — preset owner
  - `name` (text, NOT NULL) — user-facing preset name
  - `config` (jsonb, NOT NULL) — full CaptionStudioConfig payload
  - `created_at` (timestamptz, defaults to now())

3. Security
- RLS enabled on `caption_studio_presets`.
- Four owner-scoped policies (SELECT / INSERT / UPDATE / DELETE) scoped to
  authenticated users via auth.uid() = user_id.
- Grants: SELECT, INSERT, UPDATE, DELETE to `authenticated`; ALL to
  `service_role` (server-side code).

4. Notes
- user_id defaults to auth.uid() so client inserts may omit it.
- Presets are private per user; no sharing between accounts.
*/

CREATE TABLE IF NOT EXISTS caption_studio_presets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  name text NOT NULL,
  config jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE caption_studio_presets ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON caption_studio_presets TO authenticated;
GRANT ALL ON caption_studio_presets TO service_role;

DROP POLICY IF EXISTS "select_own_caption_presets" ON caption_studio_presets;
CREATE POLICY "select_own_caption_presets"
ON caption_studio_presets FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_caption_presets" ON caption_studio_presets;
CREATE POLICY "insert_own_caption_presets"
ON caption_studio_presets FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_caption_presets" ON caption_studio_presets;
CREATE POLICY "update_own_caption_presets"
ON caption_studio_presets FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_caption_presets" ON caption_studio_presets;
CREATE POLICY "delete_own_caption_presets"
ON caption_studio_presets FOR DELETE
TO authenticated
USING (auth.uid() = user_id);
