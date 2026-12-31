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

See `docs/` for the product, technical and protocol docs.
