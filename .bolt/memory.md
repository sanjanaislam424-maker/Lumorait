# Project memory

## Product intent & audience

- Full-stack micro-task and SMM (social media marketing) web application
- Includes Lumora Coin economy, gamified rewards, and super admin dashboard
- Humorous personal assistant UI persona ("Lumora IT" assistant)
- Vite + React frontend; backend uses serverless functions (Supabase DB already integrated — never re-provision)
- App is bilingual (Bangla/English); user-facing strings (e.g. city names) must match active app language
- Live weather/location display expected anywhere temperature is shown; compact in floating/header UI
- AI Shorts Editor is a core feature: source-video captioning with font/style/animation/position controls and export

## Brand personality & voice

- Assistant uses humor; official Lumora IT identity
- AI replies must be plain text only (no markdown symbols) — chat widget renders raw text

## Visual design & UX direction

- Vite + React + Tailwind CSS + lucide-react icons (per `.bolt/prompt`)
- Chat widget renders plain text only; AI responses aligned LEFT, user messages RIGHT
- Typing indicator (three dots) only before streamed text arrives; hide once text starts
- Admin Gemini key list: test button (flask icon) per key; green "Valid" with token count + model on success, red error on failure; usage stats (request count, total tokens, last-used date) below each key; error banners include retry button
- Message timestamp tooltip floats directly below the bubble on hover/tap; fade-and-slide animation
- Support/Report modal: screenshot upload (thumbnail preview + file input) only for Bug Report and Feedback; Ask Question omits screenshot; admin Support tab renders attached screenshots inline
- Weather display format: `City • Temp°C` (e.g. `খুলনা • 24°C`); subtle refresh/retry icon; refresh spinner while fetching; no blank/crashed states
- Shorts editor 2-mode selector: two prominent cards at workspace top. Mode A "Match Reference Video (Auto AI)" shows only source + reference (max 45s) uploads, hides all manual Caption Studio controls, shows read-only "Auto-matching style from your Reference Video" badge. Mode B "Custom Manual Edit" shows full Caption Studio (language, 20+ fonts + custom upload, visual styles, animations, colors, position, words-per-line) and hides reference box
- Editor header shows live coin balance badge (green, `Coins` icon) beside the quota badge
- Coin prompt UX: "Monthly quota used — Generate with 1,000 Coins" confirmation showing balance; "Insufficient coins (N needed)" messages include top-up/upgrade links; watermark removal is a checkbox in the export panel showing balance

## Decisions, constraints & rationale

- Gemini API key stored in DB table (not `.env`); streaming responses; full reply saved after stream
- Client stream reader: 45s idle timeout, retries once only before any text appears
- Token tracking: `ai-chat` function extracts `usageMetadata`, persists per-key stats via atomic increment RPC
- **Key validation changed:** test-key edge function verifies a key by listing available models (no test message) — any valid free/paid key passes regardless of accessible model versions
- **Video analysis model:** uses `gemini-3.5-flash-lite` via a single `GEMINI_MODEL` constant; if a key lacks that model, server falls back to the first accessible flash model and retries
- System prompt: VIP = 0% service charge; no markdown symbols in replies
- Support routing split: Bug Report & Feedback create session with status `pending_human` (admin panel); Ask Question routes directly to AI (no admin routing, no screenshot); ChatWidget `routeToAdmin` flag sets `pending_human` on creation
- Admin user fetch uses SECURITY DEFINER RPC `admin_list_users`; rejects non-admin roles with P0001; UI `isDevAdmin` dev bypass mismatches RPC role check
- Weather widget (`useWeather` hook, Dashboard header): Geolocation → reverse geocode → Open-Meteo; fallbacks IP geolocation → localStorage cache (30 min/location) → seasonal estimate; no hardcoded city names
- **Coin balance:** single source of truth is the existing `lumora_coins` column on `profiles` (reused; no duplicate `coin_balance` column created)
- **Quota & coin rules (server-enforced in `/api/analyze-video`):** monthly limits free=3 / pro=30 / vip=100; if exhausted for ANY plan, allow generation for 1,000 coins — deducted atomically only after successful analysis; if balance < 1,000, block with insufficient-coins message. All checks/deductions server-side via row-locked RPC; balances can never go negative or be bypassed client-side
- **Watermark rules:** VIP always exports clean (free); Free/Pro export with `lumorait` watermark by default; 300-coin removal requires a server endpoint that verifies balance, atomically debits, and returns `watermarkRemoved: true` authorization before client export skips the overlay; insufficient balance still allows free watermarked export
- **Ledger:** every deduction logged in new `coin_transactions` table (user_id, amount, reason e.g. `extra_video_generation` / `watermark_removal`, resulting balance, created_at); users can view only their own transactions
- Mode A auto-matching uses `/api/analyze-style` + `/api/analyze-video` over the existing round-robin `api_keys` pool

## Open questions & assumptions

- **Security risk:** Gemini API key in publicly readable DB table; needs rotation to protected secret. Deferred due to app-settings loading impact
- **Pricing mismatch:** Pro tier service charge — 2% (membership table) vs exempt (Wallet/Buy & Convert pages)? User to confirm
- Assumption: serverless cold starts may cause long first-request latency (observed 120s timeout)
- Pending fix: detailed console error logging in `fetchAdminUsers` and retry button in `AdminUsersTab` error banner; verify test user role/admin profile existence
- Admin Support tab image rendering, timestamp tooltip, and live weather widget not yet verified in real browser/GPS conditions
- Weather widget: Open-Meteo geocoding/API accuracy for Bangla city names unconfirmed
- New model validation/fallback logic in shorts functions not yet verified end-to-end with real keys lacking `gemini-3.5-flash-lite`
- Shorts editor coin flows (quota-exceeded coin deduction, watermark-removal purchase) and export flow not yet exercised in a real browser; user should test one normal run plus a coin-path run with a test balance