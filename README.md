# Nearspace

A calm, browser-based 2D virtual office. Walk an avatar around a continuous pixel-art office floor, talk to anyone nearby, and step into closed meeting rooms, team areas, Focus Zones, or a Town Hall.

## Features (v3)

- **Unified Light/Dark Design System & Redesigned Flows:**
  - **Home (`/`):** interactive product-in-motion preview (respects `prefers-reduced-motion`, with Play/Pause), accurate capacity limits, and Light/Dark/Auto theme toggle.
  - **Offices-first Dashboard (`/dashboard`) & 4-Step Create Wizard (`/dashboard/new`):** real architectural `MapPreview` thumbnails, live online counts, confirmation dialogs for reset/delete, and a step-by-step **Name → Template → Teams → Invite** creation flow.
  - **Full-bleed Office HUD:** 100% viewport map with no permanent top banners, top-left floating office/area pill, floating remote video tiles only when someone else is connected, movable/minimizable self-view tile, 3-zone bottom bar with inline Mic/Cam device pickers, Settings popover, and a **live-map Manage Office side panel** (click any area on the live map to edit it).
- **One continuous office, many teams:** Departments (Engineering, Design, Product, HR, Sales, etc.) are areas on one map — never separate links. Owners add, rename, recolour, and assign teams to fixed template slots live.
- **Templates with live preview:**
  - **Studio:** 2 team areas, cosy framing, up to 10 people
  - **Company floor:** 4–6 flexible areas, 2 meeting rooms, Focus Zone, Central Social Hub, cafeteria & lounge, up to 30 people
  - **Campus:** 8 team areas + Town Hall event space & 2 meeting rooms, up to 40 people
- **Space types, Knock/Admit & server-enforced access rules:**
  - **Open team areas / Lounge / Cafeteria / Reception:** open-floor proximity audio & video (connect ≤ 160 px, disconnect > 200 px, linear volume fade, max 6 nearest videos).
  - **Closed team areas & Meeting rooms:** isolated LiveKit rooms with server-enforced media privacy; clicking a restricted closed room lets visitors **Knock** so an authorized insider can **Admit** (granting a session-scoped door pass) or **Decline** (with 15 s timeout & empty/not-allowed feedback). A URL `?team=<slug>` never grants access to a `team_only` team.
  - **Focus Zone:** zero proximity audio/video enforced server-side (`quiet` state); movement and chat keep working.
  - **Town Hall:** owner designates speakers from the People tab; non-speakers receive `canPublish: false` LiveKit tokens and cannot publish audio, video, or screen share.
- **Calm CC0 Art, Characters, Synced Animations & Social Actions:**
  - [Kenney Roguelike Indoor](https://opengameart.org/content/roguelike-indoor-pack) (CC0 1.0) 16×16 base + custom CC0 tiles: calm wide-plank oak, matte slate, and studio linen floors (zero brick, zero seams at any zoom), tucked ergonomic swivel chairs, Engineering dual-monitor workstations & server racks, Design drawing tablets & studio easels, Product kanban boards, and Central Social Hub with water cooler.
  - **Synced animations & props:** sit & type (`⌨️`) at any free desk chair, sit at meeting/bistro chairs, coffee (`☕`) at the espresso machine, stand on movement, `🎧` headphones when Busy, `📱` phone when Away, 6 synced gestures (`👋` Wave, `👏` Clap, `👍` Thumbs up, `❤️` Heart, `✋` Raise hand, `💃` Dance), real LiveKit voice-level talking rings, join/leave ripples, and `prefers-reduced-motion` support.
  - **Click-a-person social actions:** Walk to, Follow (auto-stops on manual move or restricted closed rooms), Wave (notifies target), Message, and Knock — none bypasses server room access.
- **Remembered profiles:** `office_members` stores name, avatar, and team per user per office (with RLS & block-list enforcement). Returning visitors see a one-click **"Join as `<name>`"** card with Edit & Back navigation, and a Leave confirmation dialog (`Stay` / `Leave office`).
- **Reliability & limits:** 30 s auto-reconnect window, stale-session deduplication on sudden reload, 10-minute idle disconnect with **Rejoin**, parallel 3.5 s `DeviceCheck` timeout recovery, configurable cap up to 40, and degraded mode if LiveKit is unavailable or over quota.
- **Public demo office (`/o/demo`):** includes **Alex (Demo Bot)** playing local Web Audio chimes (zero LiveKit minutes), a dismissible 3-step tutorial, closed glass meeting rooms, and a Focus Zone.

## Stack

- **Monorepo:** pnpm workspaces (`apps/web`, `apps/realtime`, `packages/shared`)
- **Web:** Next.js 16 (App Router), React 19, TypeScript strict, Tailwind CSS v4, Phaser 4.3, `livekit-client`, `@colyseus/sdk`, `@supabase/ssr`
- **Realtime:** Node 22+, `@colyseus/core` 0.18, `@colyseus/ws-transport`, `livekit-server-sdk`, `@supabase/supabase-js`, Zod
- **Database:** Supabase Postgres with Row Level Security (`supabase/migrations/`)
- **Tests:** Vitest (unit + integration), 40-client load test (`load-test.ts`), and Playwright (e2e)

## Local setup

Requirements: Node 22+ and pnpm 10.

```bash
pnpm install
```

1. **Copy env files** (never commit `.env` or `.env.local`):
   - `apps/realtime/.env.example` → `apps/realtime/.env`
   - `apps/web/.env.example` → `apps/web/.env.local`
2. **Supabase setup:**
   - Run [supabase/migrations/20261231000000_init_nearspace.sql](supabase/migrations/20261231000000_init_nearspace.sql) in the SQL Editor.
   - Run [supabase/migrations/20261231000001_v2_schema.sql](supabase/migrations/20261231000001_v2_schema.sql) in the SQL Editor (adds `teams`, `office_members`, `template_id`, `floor_theme`, `max_people`, `layout_config`; migrates existing offices including `demo` to `company`; includes rollback notes).
   - Enable **Anonymous Sign-Ins** and **Email** (and optionally **Google**) under Authentication → Providers.
   - Add `http://localhost:3000/auth/callback` under Authentication → URL Configuration → Redirect URLs.
3. **Run both servers:**
   ```bash
   pnpm dev        # web on http://localhost:3000, realtime on http://localhost:2567
   ```
   Routes: `/` (landing), `/signin` (owner), `/dashboard` (owner offices), `/dashboard/new` (4-step create wizard), `/o/demo` (public demo), `/o/[inviteCode]` (guest invite), `/preview` (sample room), `/play` (local dev without Supabase).

## Performance & 40-Client Load Test

Run the reproducible 40-client Campus load test locally:

```bash
pnpm --filter @nearspace/realtime loadtest
```

Measured results (Windows laptop, Node 24, server + 40 WebSocket clients in-process, 15 Hz movement + chat for 5 s):

| Metric                            | Measured                                     |
| --------------------------------- | -------------------------------------------- |
| Concurrent clients                | 40 (41st rejected by `maxClients`)           |
| State convergence                 | 100% (all 40 clients saw 40 players)         |
| Join latency (avg / p95 / max)    | 202.6 ms / 218.9 ms / 219.1 ms               |
| Server-validated moves            | 2,600 moves, 0 spurious corrections          |
| Event loop delay (p95 / max)      | 18.07 ms / 43.55 ms (under 50 ms patch tick) |
| Process RSS (server + 40 clients) | 212 MB                                       |

### LiveKit Cloud Participant-Minute Estimate

LiveKit Cloud counts **1 participant-minute per connected user per minute** (Free Build tier: **5,000 participant-minutes/month**, hard cap).

| Template      | Active users | Participant-minutes / hour | Free tier (~5,000 min/mo) |
| ------------- | ------------ | -------------------------- | ------------------------- |
| Studio        | 10           | 600 min/hr                 | ~8.3 hours/month          |
| Company floor | 30           | 1,800 min/hr               | ~2.7 hours/month          |
| Campus        | 40           | 2,400 min/hr               | ~2.1 hours/month          |

- **Cost savings built in:** Focus Zones disconnect LiveKit completely (`0 min`), open-floor `autoSubscribe: false` with max 6 nearby videos minimizes WebRTC egress, and Demo Bot audio runs locally via Web Audio API (`0 min`).
- **Over-quota / unavailable:** movement, presence, and text chat continue working uninterrupted with a clear banner and **Retry** button.

## Commands

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm e2e
pnpm --filter @nearspace/realtime loadtest
pnpm --filter @nearspace/shared assets:v2   # regenerate v2 tileset + 14 avatars
pnpm --filter @nearspace/shared map:v2      # regenerate 48x32 v2 Tiled map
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

## Docs

See `docs/` for `PRD.md`, `TRD.md`, `APP_FLOW.md`, `DATA_AND_PROTOCOL.md`, `DECISIONS.md`, and `WAR_STORIES.md`. Asset credits are in `CREDITS.md`.
