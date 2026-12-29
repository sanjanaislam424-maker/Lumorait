import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/gemini.ts";

// Tests a Gemini key with a lightweight request; on success stores it in the
// shared `shorts_api_keys` pool and flips `editor_unlocked` on the submitter's
// profile. Uses the user's own JWT (not service role) so RLS governs writes.
//
// Body: { apiKey: string, apiKeyEmail: string } — apiKeyEmail is the
// Google/Gmail address that owns the key (required, validated). The submitter's
// own app identity is stored separately as added_by_user_id / added_by_email.
const TIMEOUT_MS = 20_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getAuthed(req: Request) {
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: `Bearer ${token}` } } }
  );
}

async function testKey(apiKey: string): Promise<{ ok: boolean; message: string; model?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "hello" }] }],
          generationConfig: { maxOutputTokens: 8 },
        }),
        signal: controller.signal,
      }
    );
    if (res.ok) return { ok: true, message: "Valid", model: "gemini-2.5-flash" };
    const raw = await res.text().catch(() => "");
    let msg = `Gemini error ${res.status}`;
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.error?.message === "string") msg = parsed.error.message.slice(0, 200);
    } catch { /* keep default */ }
    return { ok: false, message: msg };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof DOMException && err.name === "AbortError"
        ? "Request timed out"
        : "Network error reaching Gemini",
    };
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const db = getAuthed(req);
    if (!db) return jsonResponse({ ok: false, message: "Not signed in" }, 401);

    const { data: userData } = await db.auth.getUser();
    const user = userData?.user;
    if (!user) return jsonResponse({ ok: false, message: "Not signed in" }, 401);

    const { apiKey, apiKeyEmail } = await req.json();
    if (!apiKey || typeof apiKey !== "string" || !apiKey.trim()) {
      return jsonResponse({ ok: false, message: "No API key provided" }, 400);
    }
    if (!apiKeyEmail || typeof apiKeyEmail !== "string" || !EMAIL_RE.test(apiKeyEmail.trim())) {
      return jsonResponse({ ok: false, message: "A valid email for this API key is required" }, 400);
    }
    const key = apiKey.trim();
    const keyEmail = apiKeyEmail.trim().toLowerCase();

    const test = await testKey(key);
    if (!test.ok) {
      return jsonResponse({ ok: false, message: test.message }, 200);
    }

    const { data: profile } = await db
      .from("profiles")
      .select("id, full_name, phone")
      .eq("id", user.id)
      .maybeSingle();
    if (!profile) return jsonResponse({ ok: false, message: "Profile not found" }, 404);

    const email =
      (user.email ?? "").trim() ||
      (typeof profile.phone === "string" && profile.phone.includes("@")
        ? profile.phone
        : `${profile.phone || profile.id}@lumora.local`);
    const displayName = profile.full_name || profile.phone || email;

    // RLS pin: added_by_user_id must equal auth.uid() — set server-side.
    const { error: insertError } = await db.from("shorts_api_keys").insert({
      api_key: key,
      api_key_email: keyEmail,
      added_by_user_id: user.id,
      added_by_email: email,
    });
    if (insertError) {
      console.error("test-and-save-key insert failed:", insertError);
      return jsonResponse({ ok: false, message: "Could not save key" }, 500);
    }

    const { error: updateError } = await db
      .from("profiles")
      .update({ editor_unlocked: true })
      .eq("id", user.id);
    if (updateError) {
      console.error("test-and-save-key unlock failed:", updateError);
      return jsonResponse({ ok: false, message: "Key saved but unlock failed — try again" }, 500);
    }

    return jsonResponse({ ok: true, message: `Valid — ${displayName}`, model: test.model }, 200);
  } catch (err) {
    console.error("test-and-save-key error:", err);
    return jsonResponse({ ok: false, message: "Server error while testing key" }, 500);
  }
});
