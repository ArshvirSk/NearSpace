# War stories

Format: **Bug** → **Cause** → **Fix**.

## Phase 0

- **Bug:** `typescript@latest` (7.1.2) and `eslint@latest` (10) would have broken lint tooling.
  **Cause:** typescript-eslint peers `typescript <6.1`; eslint-config-next's plugins peer up to ESLint 9. pnpm printed "unmet peer" warnings.
  **Fix:** pinned TypeScript 6.0.3 and ESLint 9. See DECISIONS.md.

## Phase 1

- **Bug:** the "16th person is rejected" test passed a join instead of failing.
  **Cause:** `joinOrCreate` quietly creates a second room instance when the first is full, so the 15-person limit was bypassed.
  **Fix:** one explicit office room (`main`, no auto-dispose) and `joinById`. Phase 4 must keep one room per office and join by id.
- **Bug (avoided before shipping):** React StrictMode mounts effects twice in dev. Leaving the room in the game component's cleanup would have dropped the connection straight after joining.
  **Fix:** the room is owned and left by the parent component; the game component only destroys Phaser.
- **Bug:** a PowerShell `-replace` wrote literal `\n` into source files, which broke the build.
  **Fix:** edit files with the editor tool, not shell string replaces.

## Phase 2

- **Bug:** React StrictMode dev double-mount opened and immediately aborted a real LiveKit connection, logging `missing track resolver` and showing "1 Issue" in Next.js DevTools.
  **Cause:** `MediaController` fired `media:token` synchronously in its constructor before React's dev cleanup ran.
  **Fix:** defer the initial token request by `setTimeout(0)` and cancel it in `destroy()`.
- **Bug:** `office.spec.ts` timed out once on its first run with Asha returned to `"You left the office."` during the 8-second wall walk; the next isolated run passed cleanly.
  **Cause:** unconfirmed (could be dev server reload right after running `pnpm build` alongside `next dev`, or a transient disconnect).
  **Fix:** noted for Phase 5 reconnect handling; do not leave `pnpm build` overwriting `.next` while `next dev` serves tests.

## Phase 3

- **Bug:** `t.map(t.string())` failed TypeScript compilation in `@colyseus/schema` v5.
  **Cause:** v5 `t.map()` accepts a Schema constructor or a raw primitive string (`"string"`), not a `FieldBuilder`.
  **Fix:** changed to `t.map("string")` and read values safely with `String(...)`.
- **Bug:** `media.test.ts` assertion expected numeric `TrackSource` enum values in the verified JWT claims.
  **Cause:** `livekit-server-sdk` serializes `canPublishSources` in JWT claims as string names (`"camera"`, `"microphone"`, `"screen_share"`, `"screen_share_audio"`).
  **Fix:** assert against the string claim values.
- **Bug:** the new private-room Playwright test saw `people === 4` instead of `2`.
  **Cause:** custom `browser.newContext()` instances created in `enter()` were not closed after the previous test, leaving old avatars connected in the shared `main` room.
  **Fix:** close custom contexts in `finally`, click Leave in the device-check test, and set `workers: 1` in `playwright.config.ts`.
