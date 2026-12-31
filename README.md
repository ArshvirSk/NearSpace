# Nearspace

A browser-based 2D virtual office. Walk up to someone to see and hear them. Work in progress (Phase 0: scaffolding).

## Requirements

Node 22+ and pnpm 10.

## Commands

```bash
pnpm install
pnpm dev        # web on :3000, realtime on :2567
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm e2e        # Playwright (run `pnpm --filter @nearspace/web exec playwright install chromium` once)
```

Copy `apps/*/.env.example` to `.env` (web: `.env.local`) and fill in values. Never commit them.

## Phase 1–2: try it

`pnpm dev`, then open http://localhost:3000/play in two browser windows, enter a name, pick an avatar, check your mic/camera, and walk with WASD, arrow keys or by clicking. Walk close to hear/see each other (the faint blue ring shows the 160 px connect radius) and walk away beyond 200 px to disconnect. Regenerate the map and sprites with `pnpm --filter @nearspace/shared assets`.

If `apps/realtime/.env` has LiveKit keys (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`), the top-right badge shows `Media: connected`. Without them, movement still works and a banner explains media is unavailable.

Phase 3 adds private-room media isolation (`Meeting room A`, `Meeting room B`, with live occupancy counts on the map) and screen sharing (one share per area, enforced by server lock + LiveKit `canPublishSources`, with an Enlarge / Shrink view).

## Phase 4: Supabase setup

1. Run [supabase/migrations/20261231000000_init_nearspace.sql](supabase/migrations/20261231000000_init_nearspace.sql) in the Supabase SQL Editor.
2. In Supabase Dashboard → Authentication → Providers, enable **Anonymous Sign-Ins** (for guests), **Email** (magic link for owners), and optionally **Google**. Add `http://localhost:3000/auth/callback` to Redirect URLs.
3. Add `NEXT_PUBLIC_REALTIME_URL=ws://localhost:2567`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to `apps/web/.env.local` (never put `SUPABASE_SERVICE_ROLE_KEY` in `apps/web`).
4. Sign in at http://localhost:3000/signin, create an office at `/dashboard`, and share its `/o/<inviteCode>` link.

Routes: `/signin` (owner), `/dashboard` (owner offices & invite reset), `/o/[inviteCode]` (guest entry with anonymous sign-in), `/play` (local dev without Supabase).

## Phase 5: reconnect, limits and error states

- Drops under 30 seconds auto-reconnect via Colyseus (`allowReconnection`), restore position and area, and re-acquire the LiveKit media token.
- 10 minutes without keyboard, pointer, wheel, move, chat, or status activity triggers an idle disconnect with a **Rejoin** button.
- Designed states for loading, permission denied, reconnecting, office full (15 max), invalid link, removed by owner, idle disconnect, media unavailable, and small screen (< 768 px).

See `docs/` for the product, technical and protocol docs.
