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

See `docs/` for the product, technical and protocol docs.
