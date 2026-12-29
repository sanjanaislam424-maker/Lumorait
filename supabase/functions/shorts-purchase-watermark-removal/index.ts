import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/gemini.ts";

// Purchases watermark removal for the current export: atomically debits 300
// coins from the user's main coin balance (profiles.lumora_coins) via the
// SECURITY DEFINER RPC `shorts_purchase_watermark_removal`, which also logs a
// coin_transactions row. VIP users never call this (they export clean free).
//
// Auth: user JWT from the Authorization header. The RPC enforces the balance
// server-side; the client cannot forge the authorization.
//
// Payload: {} (empty). Response: { ok: true, watermarkRemoved: true, balance }.

const WATERMARK_REMOVAL_COINS = 300;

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

    // Friendly pre-check so the UI can show a precise message; the RPC is the
    // authoritative atomic check.
    const { data: profile } = await userDb
      .from("profiles")
      .select("lumora_coins, membership_tier")
      .eq("id", user.id)
      .maybeSingle();
    if (!profile) return jsonResponse({ ok: false, message: "Profile not found" }, 404);

    if ((profile.membership_tier ?? "free") === "vip") {
      return jsonResponse({
        ok: true,
        watermarkRemoved: true,
        balance: profile.lumora_coins,
        vipFree: true,
      }, 200);
    }

    if ((profile.lumora_coins ?? 0) < WATERMARK_REMOVAL_COINS) {
      return jsonResponse({
        ok: false,
        message: `Insufficient coins (${WATERMARK_REMOVAL_COINS} needed)`,
        code: "insufficient_coins",
        coinBalance: profile.lumora_coins,
      }, 403);
    }

    const { data, error } = await userDb.rpc("shorts_purchase_watermark_removal");
    if (error) {
      const msg = error.message || "";
      if (msg.includes("insufficient_coins")) {
        return jsonResponse({
          ok: false,
          message: `Insufficient coins (${WATERMARK_REMOVAL_COINS} needed)`,
          code: "insufficient_coins",
          coinBalance: profile.lumora_coins,
        }, 403);
      }
      console.error("purchase_watermark_removal rpc failed:", error);
      return jsonResponse({ ok: false, message: "Purchase failed — try again" }, 500);
    }

    return jsonResponse({
      ok: true,
      watermarkRemoved: data?.watermarkRemoved === true,
      balance: data?.balance ?? 0,
    }, 200);
  } catch (err) {
    console.error("shorts-purchase-watermark-removal error:", err);
    return jsonResponse({ ok: false, message: "Server error during purchase" }, 500);
  }
});
