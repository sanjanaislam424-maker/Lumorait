import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/gemini.ts";

// Analyzes an uploaded long video with Gemini flash models and returns 4-6
// viral short-clip suggestions with synced captions.
//
// Key handling: pulls the whole active pool from `shorts_api_keys` with the
// service role (keys are never sent to the client), tries keys in strict
// round-robin (least-recently-used first), and marks each attempted key.
// The user's monthly quota is consumed only after a successful analysis.
//
// Payload: { videoBase64: string, mimeType: string } (video up to ~15 MB
// inline). Response: { ok: true, clips: [{ title, start_time, end_time,
// captions: [{ start, end, text }] }] }.

const GEMINI_MODEL = "gemini-3.5-flash-lite";
const MODELS = [GEMINI_MODEL];
const TIMEOUT_MS = 120_000;
const MAX_INLINE_BYTES = 15 * 1024 * 1024;

const PROMPT = `You are a viral short-form video editor. Analyze the attached video (audio may be Bengali and/or English) and pick the 4 to 6 highest-impact moments that would work as viral shorts.

Rules:
- Each clip must be under 60 seconds.
- start_time and end_time use HH:MM:SS format, based on the actual video timeline.
- For every clip, write captions: an array of { start, end, text } entries synced to the spoken words. start/end are seconds (number, one decimal allowed). Keep each caption line under 42 characters. Translate nothing — keep the spoken language.
- title: a short catchy label (max 60 chars) in the spoken language.

Respond with ONLY a JSON array, no markdown fences:
[{"title":"...","start_time":"00:00:00","end_time":"00:00:45","captions":[{"start":0,"end":3.2,"text":"..."}]}]`;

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

function getServiceClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

async function generateContent(
  apiKey: string,
  model: string,
  videoBase64: string,
  mimeType: string,
  signal: AbortSignal
): Promise<Response> {
  return fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { text: PROMPT },
            { inlineData: { mimeType, data: videoBase64 } },
          ],
        }],
        generationConfig: { temperature: 0.6, maxOutputTokens: 8192, responseMimeType: "application/json" },
      }),
      signal,
    }
  );
}

// First flash model the key can actually use — used when the key's account
// does not have GEMINI_MODEL available (model-not-found).
async function firstAvailableFlashModel(apiKey: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const list = await res.json();
    const names: string[] = (list?.models ?? [])
      .filter((m: { supportedGenerationMethods?: string[] }) =>
        (m?.supportedGenerationMethods ?? []).includes("generateContent"))
      .map((m: { name?: string }) => String(m?.name ?? "").replace(/^models\//, ""))
      .filter((n: string) => n.includes("flash"));
    return names[0] ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function analyzeWithKey(
  apiKey: string,
  videoBase64: string,
  mimeType: string
): Promise<{ ok: true; clips: unknown[] } | { ok: false; retryable: boolean; message: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let res = await generateContent(apiKey, MODELS[0], videoBase64, mimeType, controller.signal);

    // Model not available on this key's account: fall back to the first
    // flash model the key can actually use, then retry once.
    if (res.status === 404) {
      const fallback = await firstAvailableFlashModel(apiKey);
      if (fallback && !MODELS.includes(fallback)) {
        res = await generateContent(apiKey, fallback, videoBase64, mimeType, controller.signal);
      }
    }

    if (!res.ok) {
      const raw = await res.text().catch(() => "");
      let msg = `Gemini error ${res.status}`;
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.error?.message === "string") msg = parsed.error.message.slice(0, 200);
      } catch { /* keep default */ }
      const retryable = res.status === 429 || res.status === 500 || res.status === 503;
      return { ok: false, retryable, message: msg };
    }
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    const cleaned = text.replace(/```json/g, "").replace(/```/g, "").trim();
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return { ok: false, retryable: false, message: "AI returned an unreadable response" };
    }
    const clips = Array.isArray(parsed) ? parsed : (parsed as any)?.clips;
    if (!Array.isArray(clips) || clips.length === 0) {
      return { ok: false, retryable: true, message: "AI returned no clips — try again" };
    }
    return { ok: true, clips: clips.slice(0, 6) };
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "AbortError";
    return { ok: false, retryable: timedOut, message: timedOut ? "Analysis timed out" : "Network error during analysis" };
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const userDb = getAuthed(req);
    if (!userDb) return jsonResponse({ ok: false, message: "Not signed in" }, 401);

    const { data: userData, error: userError } = await userDb.auth.getUser();
    const user = userData?.user;
    if (userError || !user) return jsonResponse({ ok: false, message: "Not signed in" }, 401);

    const { videoBase64, mimeType, useCoins } = await req.json();
    if (!videoBase64 || typeof videoBase64 !== "string") {
      return jsonResponse({ ok: false, message: "No video provided" }, 400);
    }
    const cleanBase64 = videoBase64.includes(",") ? videoBase64.split(",")[1] : videoBase64;
    const sizeBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (sizeBytes > MAX_INLINE_BYTES) {
      return jsonResponse({ ok: false, message: "Video too large for AI analysis (max ~15 MB). Trim it shorter first." }, 413);
    }
    const mime = typeof mimeType === "string" && mimeType.startsWith("video/") ? mimeType : "video/mp4";

    const service = getServiceClient();

    // 1. Gate: unlocked + quota. When the monthly quota is exhausted, the user
    //    may opt in to pay 1,000 coins instead (any plan). Coins are deducted
    //    ONLY after a successful analysis — the pre-check here just verifies
    //    the balance so we can fail fast with a friendly error.
    const payWithCoins = useCoins === true;
    const EXTRA_GENERATION_COINS = 1000;

    const { data: profile } = await service
      .from("profiles")
      .select("id, editor_unlocked, generations_used, generation_limit, limit_reset_at, lumora_coins")
      .eq("id", user.id)
      .maybeSingle();
    if (!profile) return jsonResponse({ ok: false, message: "Profile not found" }, 404);
    if (!profile.editor_unlocked) {
      return jsonResponse({ ok: false, message: "Editor is locked — connect a Gemini API key first", code: "editor_locked" }, 403);
    }

    const cycleElapsed = profile.limit_reset_at && new Date(profile.limit_reset_at) <= new Date();
    const quotaExhausted = !cycleElapsed && profile.generations_used >= profile.generation_limit;
    if (quotaExhausted && !payWithCoins) {
      return jsonResponse({
        ok: false,
        message: "Monthly quota used — retry with coins to continue",
        code: "quota_exceeded",
        coinBalance: profile.lumora_coins,
        extraGenerationCoins: EXTRA_GENERATION_COINS,
      }, 403);
    }
    if (quotaExhausted && payWithCoins && (profile.lumora_coins ?? 0) < EXTRA_GENERATION_COINS) {
      return jsonResponse({
        ok: false,
        message: `Insufficient coins (${EXTRA_GENERATION_COINS} needed)`,
        code: "insufficient_coins",
        coinBalance: profile.lumora_coins,
        extraGenerationCoins: EXTRA_GENERATION_COINS,
      }, 403);
    }

    // 2. Round-robin pool: least-recently-used active key first.
    const { data: keys, error: keysError } = await service
      .from("shorts_api_keys")
      .select("id, api_key")
      .eq("is_active", true)
      .order("last_used_at", { ascending: true, nullsFirst: true });
    if (keysError || !keys || keys.length === 0) {
      return jsonResponse({ ok: false, message: "No active API keys in the pool — add one in the editor settings" }, 503);
    }

    let lastMessage = "No active API keys in the pool";
    for (const k of keys) {
      const result = await analyzeWithKey(k.api_key, cleanBase64, mime);
      if (result.ok) {
        await service.rpc("shorts_touch_key", { p_key_id: k.id });
        let used: number | null = null;
        let coinsSpent = 0;
        if (quotaExhausted && payWithCoins) {
          // Atomic debit — only after success. Row-locked RPC guarantees the
          // balance can never go negative.
          const { data: newBalance, error: spendError } = await service.rpc("shorts_spend_coins", {
            p_user_id: user.id,
            p_amount: EXTRA_GENERATION_COINS,
            p_reason: "extra_video_generation",
          });
          if (spendError) {
            console.error("shorts_spend_coins failed:", spendError);
            return jsonResponse({ ok: false, message: "Analysis succeeded but the coin deduction failed" }, 500);
          }
          coinsSpent = EXTRA_GENERATION_COINS;
        } else {
          const { data: usedAfter, error: consumeError } = await service.rpc("shorts_consume_generation", { p_user_id: user.id });
          if (consumeError) {
            console.error("consume_generation failed:", consumeError);
            return jsonResponse({ ok: false, message: "Analysis succeeded but quota update failed" }, 500);
          }
          used = usedAfter;
        }
        return jsonResponse({ ok: true, clips: result.clips, generations_used: used, coins_spent: coinsSpent }, 200);
      }
      lastMessage = result.message;
      await service.rpc("shorts_touch_key", { p_key_id: k.id });
      if (!result.retryable) break;
    }

    return jsonResponse({ ok: false, message: lastMessage }, 502);
  } catch (err) {
    console.error("shorts-analyze-video error:", err);
    return jsonResponse({ ok: false, message: "Server error during analysis" }, 500);
  }
});
