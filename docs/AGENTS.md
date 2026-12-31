# Agent rules

## Code
- TypeScript strict mode everywhere. No `any` without a comment saying why.
- pnpm monorepo: `apps/web`, `apps/realtime`, `packages/shared`.
- Message names, schemas, map data and tunable numbers live in `packages/shared`. Never duplicate them.
- Validate every client message and HTTP body with Zod.
- Keep React out of the game loop. Phaser and React talk through a small typed event bus.

## Security
- The server decides position, zone, membership and media access. The client only requests.
- Secrets (LiveKit secret, Supabase service role key) exist only on the server. Keep `.env.example` current and never commit `.env`.
- Row Level Security on every table.

## Working style
- Small commits, one concern each.
- Add tests for movement validation, zone detection, proximity hysteresis, token issuing and permissions.
- Never claim something works unless you ran it. Camera, mic and multi-network behaviour need a human test: list the steps.
- Keep `docs/DECISIONS.md` (choice, reason) and `docs/WAR_STORIES.md` (bug, cause, fix).
