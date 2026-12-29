import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/gemini.ts";

// Matches a reference video's caption style by sending it to Gemini along with
// the EXACT list of built-in fonts, visual style presets, and entrance
// animations the Caption Studio offers. Returns the closest match from those
// options as strict JSON; the client applies it to the Caption Studio config.
//
// Key handling mirrors shorts-analyze-video: whole active pool from
// `shorts_api_keys` via service role, strict round-robin (least-recently-used
// first), each attempted key marked via shorts_touch_key. No quota consumed.
//
// Payload: { videoBase64: string, mimeType: string } (up to ~15 MB inline).
// Response: { ok: true, style: {...} }.

const GEMINI_MODEL = "gemini-3.5-flash-lite";
const MODELS = [GEMINI_MODEL];
const TIMEOUT_MS = 90_000;
const MAX_INLINE_BYTES = 15 * 1024 * 1024;

const BENGALI_FONTS = ["Hind Siliguri", "Noto Sans Bengali", "Noto Serif Bengali", "Anek Bangla", "Tiro Bangla", "Baloo Da 2", "Galada", "Mina", "Atma", "Alkatra"];
const ENGLISH_FONTS = ["Inter", "Poppins", "Montserrat", "Bebas Neue", "Anton", "Oswald", "Playfair Display", "Roboto Condensed", "Plus Jakarta Sans", "Raleway", "Merriweather", "Barlow Condensed", "Teko", "Archivo Black", "Space Grotesk", "DM Sans", "Outfit", "Syne", "Permanent Marker", "Pacifico"];
const VISUAL_STYLES = ["bold_pop", "karaoke", "boxed_pill", "neon_glow", "clean_minimal", "thick_outline", "gradient_accent", "cinema", "dark_glass", "yellow_impact", "two_tone_shadow", "sticker_badge"];
const ANIMATIONS = ["pop_bounce", "karaoke_words", "slide_up", "slide_left", "typewriter", "fade", "scale_zoom", "blur_reveal", "elastic_spring", "line_wipe"];

const PROMPT = `You are a caption-style analyzer for short-form videos. Watch the attached reference video (up to 45 seconds) and identify its caption/typography style.

Choose the CLOSEST match for each field STRICTLY from these allowed options:

Bengali fonts: ${BENGALI_FONTS.join(", ")}
English fonts: ${ENGLISH_FONTS.join(", ")}
Visual styles: ${VISUAL_STYLES.join(", ")}
Entrance animations: ${ANIMATIONS.join(", ")}

Style guide:
- bold_pop = thick white all-caps with heavy black outline, word pop (Hormozi style)
- karaoke = current word highlighted in a different color as spoken
- boxed_pill = text inside a solid rounded pill/box
- neon_glow = glowing neon-colored text
- clean_minimal = simple thin text, minimal decoration
- thick_outline = very heavy black outline, no box
- gradient_accent = vertical color gradient text
- cinema = standard subtitle, white text on translucent dark bar
- dark_glass = frosted dark translucent card behind text
- yellow_impact = yellow text with dark outline
- two_tone_shadow = colored offset shadow behind white text
- sticker_badge = dark text on a bright white rounded sticker/badge

Respond with ONLY a JSON object, no markdown fences:
{"matched_language":"bn|en","matched_font":"<exact font name>","matched_visual_style":"<exact style id>","matched_animation":"<exact animation id>","primary_color":"#rrggbb","highlight_color":"#rrggbb","background_color":"#rrggbb or none","caption_position":"top|center|bottom","words_per_line":<2-6>,"pacing":"fast|medium|slow","zoom_rhythm":"none|subtle_punch_in|dynamic","summary":"<1-2 line description>"}`;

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
        generationConfig: { temperature: 0.3, maxOutputTokens: 1024, responseMimeType: "application/json" },
      }),
      signal,
    }
  );
}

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

async function analyzeStyleWithKey(
  apiKey: string,
  videoBase64: string,
  mimeType: string
): Promise<{ ok: true; style: Record<string, unknown> } | { ok: false; retryable: boolean; message: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let res = await generateContent(apiKey, MODELS[0], videoBase64, mimeType, controller.signal);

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
      return { ok: false, retryable: false, message: "AI returned an unreadable style response" };
    }
    const style = (parsed as any)?.style ?? parsed;
    if (!style || typeof style !== "object" || !style.matched_visual_style) {
      return { ok: false, retryable: true, message: "AI could not identify the style — try another reference" };
    }
    return { ok: true, style };
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "AbortError";
    return { ok: false, retryable: timedOut, message: timedOut ? "Style analysis timed out" : "Network error during style analysis" };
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

    const { videoBase64, mimeType } = await req.json();
    if (!videoBase64 || typeof videoBase64 !== "string") {
      return jsonResponse({ ok: false, message: "No reference video provided" }, 400);
    }
    const cleanBase64 = videoBase64.includes(",") ? videoBase64.split(",")[1] : videoBase64;
    const sizeBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (sizeBytes > MAX_INLINE_BYTES) {
      return jsonResponse({ ok: false, message: "Reference video too large for AI analysis (max ~15 MB)" }, 413);
    }
    const mime = typeof mimeType === "string" && mimeType.startsWith("video/") ? mimeType : "video/mp4";

    const service = getServiceClient();

    const { data: profile } = await service
      .from("profiles")
      .select("id, editor_unlocked")
      .eq("id", user.id)
      .maybeSingle();
    if (!profile) return jsonResponse({ ok: false, message: "Profile not found" }, 404);
    if (!profile.editor_unlocked) {
      return jsonResponse({ ok: false, message: "Editor is locked — connect a Gemini API key first", code: "editor_locked" }, 403);
    }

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
      const result = await analyzeStyleWithKey(k.api_key, cleanBase64, mime);
      await service.rpc("shorts_touch_key", { p_key_id: k.id });
      if (result.ok) {
        return jsonResponse({ ok: true, style: result.style }, 200);
      }
      lastMessage = result.message;
      if (!result.retryable) break;
    }

    return jsonResponse({ ok: false, message: lastMessage }, 502);
  } catch (err) {
    console.error("shorts-analyze-style error:", err);
    return jsonResponse({ ok: false, message: "Server error during style analysis" }, 500);
  }
});
