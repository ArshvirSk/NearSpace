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

## Phase 4

- **Bug:** migration check constraint `invite_code ~ '^[A-Za-z0-9_-]{6,64}$'` would have rejected the seeded `'demo'` office row (4 chars).
  **Cause:** minimum length 6 was stricter than `'demo'`.
  **Fix:** relaxed minimum length to 4 (`{4,64}`) in both SQL migration and `INVITE_CODE_REGEX`.
- **Bug:** `DashboardClient` triggered `react-hooks/set-state-in-effect` ESLint error when calling `setOrigin(window.location.origin)` inside `useEffect`.
  **Cause:** React 19 lint rule forbids synchronous `setState` in effects for derived values.
  **Fix:** render relative invite paths (`/o/<code>`) and read `window.location.origin` inside `copyLink()`.
- **Bug:** `GET /offices/demo` returned `404` on the live dev realtime server while all unit tests passed.
  **Cause:** `apps/realtime/.env` has real Supabase keys configured, so the server queried live Supabase before the migration (`supabase/migrations/20261231000000_init_nearspace.sql`) was executed.
  **Fix:** documented running the SQL migration and adding `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` to `apps/web/.env.local`. Also pass `new InMemoryDataStore(false)` explicitly in `OfficeRoom.test.ts` so tests stay isolated from `.env`.
- **Bug:** Opening a newly created office (`/o/dzqhBbHiZd`) returned `404` ("This invite link is invalid").
  **Cause:** PostgREST returned `42501 permission denied for table offices` because the migration revoked default grants from `anon`/`authenticated` without explicitly granting privileges to `service_role`, and `SupabaseDataStore` swallowed the error code as `null`.
  **Fix:** added `grant select, insert, update, delete ... to service_role;` for `offices`, `messages`, and `blocked_users` in the migration, and logged Supabase error codes (never payloads or secrets) in `store.ts`.

## Phase 5

- **Bug:** Google OAuth callback succeeded on `localhost:3000/dashboard` and then returned **HTTP ERROR 431** (Request Header Fields Too Large).
  **Cause:** browsers share cookies across all ports on `localhost`; stale cookies plus chunked `@supabase/ssr` Google OAuth cookies exceeded Node's 16 KB header limit.
  **Fix:** clearing `localhost` cookies resolved it immediately (documented for local dev).
- **Bug:** Playwright `getByRole("alert")` in `states.spec.ts` failed strict mode with 2 matches.
  **Cause:** Next.js renders its own hidden `#__next-route-announcer__` with `role="alert"`.
  **Fix:** scope the locator to `page.getByRole("main").getByRole("alert")`.

## v2 Phase A

- **Bug:** `phaseA.test.ts` asserted `room.state.players.get(id).teamId` immediately after receiving `profile:updated` and read `""`.
  **Cause:** Colyseus delivers direct `client.send()` messages immediately, while schema state patches flush on the next 50 ms tick.
  **Fix:** `waitFor` both the `profile:updated` message and the synced schema state field.
- **Bug:** `createEndpoint("/offices/:inviteCode", { method: "OPTIONS" })` failed TypeScript compilation.
  **Cause:** Colyseus's router type only allows standard methods and already handles CORS `OPTIONS` preflight internally.
  **Fix:** removed the explicit `OPTIONS` route.

## v2 Phase B (Sample Room)

- **Bug:** First `/preview` screenshots showed the top toolbar overlapping upper bookshelves/wall art, and the top wall row clipped above the viewport.
  **Cause:** Toolbar used an absolute overlay and `baseZoom = 1.6` on a 24×15 map exceeded the 760 px canvas height (`480 × 1.667 = 800 px`).
  **Fix:** switched layout to `flex-col` (toolbar above canvas), widened sample room to 26×15 so `minFillZoom()` fits height cleanly, and centered on `(MAP_W / 2, MAP_H / 2)` so top windows, world map, art, whiteboard, and entrance mat are all visible.
- **Bug:** Stacked Kenney horizontal table tiles (`0,9..2,9` and `0,10..2,10`) rendered as two separate tables with a double runner seam.
  **Cause:** Each Kenney row is its own bordered 3×1 table rather than halves of a 3×2 conference table.
  **Fix:** replaced `MEET_*` with a seamless custom 3×2 oak `meetingTableTile(row, col)` using Kenney's palette plus centerpiece strip, mic puck, laptop, and notepad.
- **Bug:** Boardroom room label collided with Maya's name tag, and the speaking ring tucked behind furniture.
  **Cause:** Label sat inside the room near Maya's position, and ring depth was `y - 1`.
  **Fix:** anchored `"Boardroom · Glass Private Room"` onto the glass partition below the door and raised speaking ring depth to `y + 1`.
- **Bug:** Engineering rug was missing its bottom dark border edge.
  **Cause:** Bottom row reused `RUG_GREEN_M` instead of bottom-edge tiles.
  **Fix:** added `RUG_GREEN_BL/BM/BR` tiles and rendered them on row `y = 7`.

## v2 Phase B (Full Map)

- **Bug:** Team rugs showed horizontal border stripes on every interior row.
  **Cause:** `rug()` reused top-bordered `*_L/M/R` tiles for middle rows instead of borderless center tiles.
  **Fix:** added `*_ML/MM/MR` tiles for all 4 rug palettes (`rust`, `green`, `blue`, `gold`) so borders appear only on the outer perimeter.
- **Bug:** `studio` floor theme showed faint 1 px dark horizontal seams at fractional zoom (`1.4×`).
  **Cause:** Phaser camera background defaulted to `#2d2620`, visible through subpixel rounding gaps between edge-to-edge floor sprites.
  **Fix:** added `THEME_BG` matching each floor theme (`warm`, `slate`, `studio`) and updated `cameras.main.setBackgroundColor(...)` on init and live theme switches.
- **Bug:** `office.spec.ts` threw a strict-mode violation for `getByLabel("Avatar 1")`.
  **Cause:** bumping `AVATAR_COUNT` to 14 added `Avatar 10`..`Avatar 14`, which all substring-match `Avatar 1`.
  **Fix:** passed `{ exact: true }` to `getByLabel(...)`.
- **Note:** walking straight out of `room-a` logs LiveKit `User-Initiated Abort` data-channel console errors on the old room while switching rooms (no JS crash; clean disconnect handling queued for Phase D/E).

## v2 Phase C

- **Bug:** suddenly reloading or disconnecting in a browser tab showed a duplicate avatar for ~30 seconds before it disappeared.
  **Cause:** an unclean tab reload triggered `onDrop` + `allowReconnection(client, 30)`, keeping the old session in `state.players` while the reloaded page joined as a new session with the same `userId`.
  **Fix:** added `pagehide`/`beforeunload` consented `room.leave(true)` on the client AND server-side `userId` deduplication in `OfficeRoom.onJoin` that immediately rejects any pending reconnection deferred and evicts the stale session (restoring its last valid position cleanly).

## v2 Phase D

- **Bug:** walking between areas (e.g. open floor ↔ Meeting room A or Focus Zone) popped up a Next.js DevTools red console error: `DataChannel error on lossy: User-Initiated Abort, reason=`.
  **Cause:** server-side `removeParticipant` + client `room.disconnect()` tears down Chromium's SCTP data channels mid-flight, and `livekit-client`'s `RTCEngine` logs that benign teardown via `console.error` even though Nearspace sets `canPublishData: false`.
  **Fix:** wrapped `getLogger(LoggerNames.Engine).methodFactory` once in `MediaController.ts` to filter only benign `DataChannel error` / `User-Initiated Abort` teardown logs while keeping all real LiveKit engine errors intact.

## v3 Phase 1

- **Bug:** typing in Chat or People Search inside the office dropped `W`, `A`, `S`, `D`, and `Space` characters (e.g. `"Hello from QA audit"` became `"Hellofrome2e!"`).
  **Cause:** Phaser's `kb.disableGlobalCapture()` alone does not stop `kb.createCursorKeys()` or `kb.addKeys("W,A,S,D")` from registering `preventDefault()` captures on those keycodes. Existing Playwright tests used `.fill()` which bypassed `keydown` events.
  **Fix:** passed `enableCapture = false` to `kb.addKeys("W,A,S,D", false)`, explicitly called `kb.removeCapture([W, A, S, D, UP, DOWN, LEFT, RIGHT, SPACE])` in `OfficeScene.ts`, and upgraded E2E tests to use `pressSequentially(...)` so real keyboard capture regressions are always caught.

- **Bug:** `DeviceCheck` stayed stuck on `"Checking…"` when a headless browser or stalled hardware prompt never resolved `getUserMedia`.
  **Cause:** `getUserMedia` has no native timeout, and sequential mic + camera probes doubled worst-case wait time.
  **Fix:** ran mic and camera probes in parallel via `Promise.allSettled` with a 3.5 s `withTimeout` guard so the UI always resolves to an actionable fallback while still letting the user enter.

- **Bug:** Next.js route announcer announced `"Open Nearspace on a laptop"` on desktop viewports.
  **Cause:** `SmallScreenGuard` used an `<h1>` element hidden via `md:hidden`, which was still the first `<h1>` in the DOM.
  **Fix:** changed `SmallScreenGuard`'s heading to a `<p>` and updated `document.title` inside `OfficeClient` to `${officeName} · Nearspace`.

## v3.1 Part A

- **Bug:** Next.js showed a `"1 Issue"` hydration error badge on `/dashboard` and `/dashboard/new`, and `ThemeToggle` briefly showed two selected pills (`Light` and `Auto`).
  **Cause:** `ThemeProvider` read `window.localStorage` inside a `useState` initializer, producing different initial state between SSR (`"system"`) and client (`"light"`/`"dark"`).
  **Fix:** switched `ThemeProvider` to `useSyncExternalStore(subscribeTheme, readStoredTheme, () => "system")`, eliminating the hydration mismatch and ensuring strictly one button is selected.

- **Bug:** Playwright E2E tests polluted the real Supabase `messages` and `office_members` tables.
  **Cause:** `playwright.config.ts` reused the local dev servers pointed at `.env` / `.env.local`.
  **Fix:** added `NEARSPACE_TEST_DB=1` (in-memory store) to `apps/realtime/src/index.ts`, configurable `distDir` (`NEXT_DIST_DIR=".next-test"`) to `apps/web/next.config.ts`, and pointed `playwright.config.ts` at isolated ports (`3001` / `2568`) with empty Supabase env vars.

- **Bug:** dynamically closed team areas only drew a thin outline rectangle instead of real walls and a door, and `ManageOfficeModal` (`390px`) overlapped the `SelfViewTile`.
  **Cause:** `OfficeScene.renderSlotSigns` drew an outline rectangle for `isClosed` open-floor slots, and `SelfViewTile` only shifted `352px` left.
  **Fix:** rendered real glass walls (`GLASS_H`/`GLASS_V`) and an animated sliding door (`dynamicDoors`) around closed slots, baked floor + decor into a single contiguous `CanvasTexture` to eliminate fractional-zoom tile seams, removed `…` truncation from `Minimap`, and passed `rightOffsetPx={manageOpen ? 420 : panelOpen ? 344 : 16}` to `SelfViewTile`.
