# Nearspace

A calm, browser-based 2D virtual office. Walk up to someone on a map to see and hear them — step into a private meeting room when you need a closed door.

## Features (v1)

- **Guest entry in seconds:** open an invite link (`/o/[inviteCode]`), pick a name and avatar, check mic/camera, and walk in using anonymous Supabase sign-in.
- **Device check before entry:** preview camera and mic level bar; permission denial explains how to fix it and still lets you enter.
- **Server-checked movement:** WASD, arrow keys, or click-to-move (A*). One Tiled JSON map (`packages/shared/src/map/office.json`) drives both Phaser and server speed/collision checks.
- **Proximity audio & video:** open floor uses LiveKit with `autoSubscribe: false` — connect ≤ 160 px, disconnect > 200 px (hysteresis), linear volume fade, max 6 nearest videos.
- **Private meeting rooms:** `Meeting room A` and `Meeting room B` use separate LiveKit rooms with short-lived (120 s) server-signed tokens; leaving evicts the participant.
- **Screen sharing:** one active share per area, enforced by a server lock and LiveKit `canPublishSources`, with an **Enlarge / Shrink (Esc)** modal.
- **Text chat:** office-wide and per-area tabs, last 50 messages loaded on join, rate limited (5 / 5 s), typing guard disables avatar movement while typing.
- **Presence & owner controls:** `free` / `busy` / `away` status (`busy` blocks open-floor proximity); owners can remove people (blocked + evicted) and reset invite links on `/dashboard`.
- **Reconnect & limits:** 30 s auto-reconnect window restoring position, area, and media; 15-person cap per office; 10-minute idle disconnect with **Rejoin**; designed states for loading, permission denied, reconnecting, office full, bad link, removed, idle, media unavailable, and small screen (< 768 px).
- **Public demo office (`/o/demo`):** includes **Alex (Demo Bot)** playing calm Web Audio chimes locally in the browser (zero LiveKit minutes) that fade in as you approach.

## Stack

- **Monorepo:** pnpm workspaces (`apps/web`, `apps/realtime`, `packages/shared`)
- **Web:** Next.js 16 (App Router), React 19, TypeScript strict, Tailwind CSS v4, Phaser 4.3, `livekit-client`, `@colyseus/sdk`, `@supabase/ssr`
- **Realtime:** Node 22+, `@colyseus/core` 0.18, `@colyseus/ws-transport`, `livekit-server-sdk`, `@supabase/supabase-js`, Zod
- **Database:** Supabase Postgres with Row Level Security (`supabase/migrations/20261231000000_init_nearspace.sql`)
- **Tests:** Vitest (unit + integration) and Playwright (e2e)

## Local setup

Requirements: Node 22+ and pnpm 10.

```bash
pnpm install
```

1. **Copy env files** (never commit `.env` or `.env.local`):
   - `apps/realtime/.env.example` → `apps/realtime/.env`
   - `apps/web/.env.example` → `apps/web/.env.local`
2. **Supabase setup:**
   - Run [supabase/migrations/20261231000000_init_nearspace.sql](supabase/migrations/20261231000000_init_nearspace.sql) in the SQL Editor (includes `service_role` grants and the seeded `'demo'` office).
   - Enable **Anonymous Sign-Ins** and **Email** (and optionally **Google**) under Authentication → Providers.
   - Add `http://localhost:3000/auth/callback` under Authentication → URL Configuration → Redirect URLs.
3. **Run both servers:**
   ```bash
   pnpm dev        # web on http://localhost:3000, realtime on http://localhost:2567
   ```
   Routes: `/` (landing), `/signin` (owner), `/dashboard` (owner offices), `/o/demo` (public demo), `/o/[inviteCode]` (guest invite), `/play` (local dev without Supabase).

## Commands

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm e2e
pnpm --filter @nearspace/shared assets   # regenerate map, tileset, and avatars
```

## Deploying (when ready)

- **Realtime (`apps/realtime` → Fly.io Mumbai `bom`):**
  ```bash
  fly launch --config apps/realtime/fly.toml --dockerfile apps/realtime/Dockerfile --no-deploy
  fly secrets set ALLOWED_ORIGINS=https://<your-vercel-domain> \
    LIVEKIT_URL=... LIVEKIT_API_KEY=... LIVEKIT_API_SECRET=... \
    SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...
  fly deploy --config apps/realtime/fly.toml
  ```
- **Web (`apps/web` → Vercel):**
  Set Root Directory to `apps/web` and add `NEXT_PUBLIC_REALTIME_URL=wss://<your-fly-app>.fly.dev`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Add your Vercel URL to Supabase Redirect URLs and Google OAuth origins (if enabled).

## Demo video

Drop a short screen recording at `apps/web/public/demo.mp4` and the landing page (`/`) automatically renders it in the preview card. Recommended script (45–60 s): land on `/`, enter `/o/demo`, walk toward Alex (Demo Bot) to hear volume rise, walk into Meeting room A, open chat, and show the owner dashboard.

## Docs

See `docs/` for `PRD.md`, `TRD.md`, `APP_FLOW.md`, `DATA_AND_PROTOCOL.md`, `DECISIONS.md`, and `WAR_STORIES.md`. Asset credits are in `CREDITS.md`.
