# Project memory

## Product intent & audience

- Full-stack micro-task and SMM (social media marketing) web application
- Includes Lumora Coin economy, gamified rewards, and super admin dashboard
- Humorous personal assistant UI persona ("Lumora IT" assistant)
- Vite + React frontend; backend uses serverless functions (Supabase DB already integrated — never re-provision)
- App is bilingual (Bangla/English); user-facing strings (e.g. city names) must match active app language
- Live weather/location display expected anywhere temperature is shown; compact in floating/header UI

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

## Decisions, constraints & rationale

- Gemini API key stored in DB table (not `.env`); streaming responses; full reply saved after stream
- Client stream reader: 45s idle timeout, retries once only before any text appears
- Token tracking: `ai-chat` function extracts `usageMetadata`, persists per-key stats via atomic increment RPC
- **Key validation changed:** test-key edge function now verifies a key by listing available models (no test message to a specific model) — any valid free/paid key passes regardless of accessible model versions
- **Video analysis model:** uses `gemini-3.5-flash-lite` via a single `GEMINI_MODEL` constant for one-line future swaps; if a key lacks that model, server falls back to the first flash model the key can access and retries. Chat/AI routes were already on a newer model list (unchanged)
- System prompt: VIP = 0% service charge; no markdown symbols in replies
- Support routing split: Bug Report & Feedback create session with status `pending_human` (admin panel); Ask Question routes directly to AI (no admin routing, no screenshot); ChatWidget `routeToAdmin` flag sets `pending_human` on creation
- Admin user fetch uses SECURITY DEFINER RPC `admin_list_users`; rejects non-admin roles with P0001; UI `isDevAdmin` dev bypass mismatches RPC role check
- Weather widget (`useWeather` hook, Dashboard header): detection chain = Geolocation API → reverse geocode → Open-Meteo; fallbacks = IP geolocation → cached localStorage → seasonal estimate. Cache 30 min per location. Permission denial never blocks task acceptance or floating timer. No hardcoded city names

## Open questions & assumptions

- **Security risk:** Gemini API key in publicly readable DB table; needs rotation to protected secret. Deferred due to app-settings loading impact
- **Pricing mismatch:** Pro tier service charge — 2% (membership table) vs exempt (Wallet/Buy & Convert pages)? User to confirm
- Assumption: serverless cold starts may cause long first-request latency (observed 120s timeout)
- Pending fix: detailed console error logging in `fetchAdminUsers` and retry button in `AdminUsersTab` error banner; verify test user role/admin profile existence
- Admin Support tab image rendering, timestamp tooltip, and live weather widget not yet verified in real browser/GPS conditions
- Weather widget: Open-Meteo geocoding/API accuracy for Bangla city names unconfirmed
- New model validation/fallback logic in shorts functions not yet verified end-to-end with real keys lacking `gemini-3.5-flash-lite`