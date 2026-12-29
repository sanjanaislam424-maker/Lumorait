# Project memory

## Product intent & audience

- Full-stack micro-task and SMM (social media marketing) web application
- Includes Lumora Coin economy, gamified rewards, and super admin dashboard
- Humorous personal assistant UI persona ("Lumora IT" assistant)
- Vite + React frontend; backend uses serverless functions
- App is bilingual (Bangla/English); user-facing strings (e.g. city names) must match active app language
- Live weather/location display expected anywhere temperature is shown; compact in floating/header UI

## Brand personality & voice

- Assistant uses humor; official Lumora IT identity
- AI replies must be plain text only (no markdown symbols) — chat widget renders raw text, so asterisks etc. show literally

## Visual design & UX direction

- Vite + React + Tailwind CSS + lucide-react icons (per `.bolt/prompt`)
- Chat widget renders plain text only; avoid markdown-formatted responses from the AI
- Typing indicator (three dots) only before streamed text arrives; hide once text starts
- Admin Gemini key list: test button (flask icon) per key; green "Valid" with token count + model on success, red error message on failure
- Usage stats below each key: request count, total tokens, last-used date
- Admin error banners include retry button
- AI responses aligned LEFT, user messages RIGHT
- Message timestamp tooltip floats directly below the bubble (not side) on hover/tap; fade-and-slide animation
- Support/Report modal: screenshot upload (thumbnail preview + file input) only for Bug Report and Feedback; Ask Question omits screenshot
- Admin Support tab renders attached screenshots inline
- Weather display format: `City • Temp°C` (e.g. `খুলনা • 24°C`); subtle refresh/retry icon; refresh spinner while fetching; no blank/crashed states

## Decisions, constraints & rationale

- Gemini API key stored in DB table (not `.env`); streaming responses; full reply saved after stream
- Client stream reader: 45s idle timeout, retries once only before any text appears
- Token tracking: `ai-chat` function extracts `usageMetadata`, persists per-key stats via atomic increment RPC
- Test-key edge function sends minimal "hello" to verify key validity
- System prompt: VIP = 0% service charge; no markdown symbols in replies
- Support routing split: Bug Report & Feedback create session with status `pending_human` (admin panel); Ask Question routes directly to AI (no admin routing, no screenshot)
- ChatWidget accepts `routeToAdmin` flag setting session to `pending_human` on creation
- Admin user fetch uses SECURITY DEFINER RPC `admin_list_users`; rejects non-admin roles with P0001; UI `isDevAdmin` dev bypass mismatches RPC role check
- **Weather widget (`useWeather` hook, Dashboard header):** detection chain = Geolocation API → reverse geocode → Open-Meteo temperature; fallback 1 = IP-based geolocation; fallback 2 = cached localStorage data; final fallback = seasonal estimate. Cache 30 min per location. Permission denial never blocks task acceptance or floating timer. No hardcoded city names.

## Open questions & assumptions

- **Security risk:** Gemini API key in publicly readable DB table; needs rotation to protected secret. Deferred due to app-settings loading impact.
- **Pricing mismatch:** Pro tier service charge — 2% (membership table) vs exempt (Wallet/Buy & Convert pages)? User to confirm.
- Assumption: serverless cold starts may cause long first-request latency (observed 120s timeout)
- Pending fix: detailed console error logging in `fetchAdminUsers` and retry button in `AdminUsersTab` error banner; verify test user role/admin profile existence
- Admin Support tab image rendering, timestamp tooltip, and live weather widget not yet verified in real browser/GPS conditions
- Weather widget: Open-Meteo geocoding/API accuracy for Bangla city names unconfirmed