# Implementation plan

| Phase | Build | Exit test |
|---|---|---|
| 0 | Monorepo, lint, tests, CI, env example | CI passes on a clean clone |
| 1 | Map, avatar, server-checked movement | Two browsers see smooth movement; walls hold |
| 2 | LiveKit, device check, proximity | Two devices on different networks hear each other and fade correctly |
| 3 | Private rooms, screen share | An outsider cannot get a token or receive media |
| 4 | Supabase auth, offices, invites, chat, presence, owner controls | Permission tests pass |
| 5 | Reconnect, limits, error states | Turning Wi-Fi off for 20 s recovers without refresh |
| 6 | Deploy, demo office with bot, README, demo video | The PRD success test passes |

Deploy a rough version at the end of Phase 2 to find network problems early.
