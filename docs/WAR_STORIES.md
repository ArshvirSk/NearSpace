# War stories

Format: **Bug** → **Cause** → **Fix**.

## Phase 0

- **Bug:** `typescript@latest` (7.1.2) and `eslint@latest` (10) would have broken lint tooling.
  **Cause:** typescript-eslint peers `typescript <6.1`; eslint-config-next's plugins peer up to ESLint 9. pnpm printed "unmet peer" warnings.
  **Fix:** pinned TypeScript 6.0.3 and ESLint 9. See DECISIONS.md.
