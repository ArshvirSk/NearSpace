# Technical requirements

## Stack
| Part | Choice |
|---|---|
| Web | Next.js (App Router, latest stable), TypeScript, Tailwind |
| 2D world | Phaser 4.3.x, maps made in Tiled (JSON) |
| Realtime state | Colyseus 0.18.x (`colyseus`, `@colyseus/sdk`) |
| Media | LiveKit Cloud (`livekit-client`, `livekit-server-sdk`) |
| Auth and data | Supabase |
| Hosting | Vercel (web), a long-running Node host near India (realtime) |
| Tests | Vitest, Playwright |

Pin exact versions in the lockfile and record them in DECISIONS.md.

## Architecture
Browser -> Next.js (pages, office management)
Browser <-> Colyseus (positions, presence, chat, media tokens)
Browser <-> LiveKit (audio, video, screen)
Colyseus -> Supabase (verify user, read office, write chat)
Colyseus -> LiveKit server API (issue tokens, remove participants)

## Identity
- Guests use Supabase anonymous sign-in. Owners use Google or email link.
- Colyseus verifies the Supabase token and the office invite code on join.

## Movement
- Client predicts its own movement and sends intent at most 15 times a second.
- Server checks speed and collisions using the same map file, then broadcasts.
- Client interpolates other avatars and corrects itself when the server disagrees.

## Media
- Each office has one LiveKit room for the open floor and one per private room.
- The realtime server issues short-lived tokens only for the area the avatar is actually in. On leaving, it removes the participant from that LiveKit room.
- Open floor: auto-subscribe off. Subscribe within CONNECT_RADIUS (160 px), unsubscribe beyond DISCONNECT_RADIUS (200 px). Volume falls with distance. At most 6 nearest videos.
- Proximity on the open floor is a convenience, not privacy. Privacy comes only from private rooms.
- The demo bot is local Web Audio in the browser, so it uses no LiveKit minutes.

## Non-functional
- Desktop Chrome, Edge, Firefox, Safari. Phones see a "use a laptop" screen.
- 60 fps target on an ordinary laptop with 15 avatars.
- Keyboard movement is ignored while typing in chat.
- Log joins, leaves, disconnect reasons and token failures. No audio, video or chat text in logs.

## Cost and risks
- LiveKit's free plan has a monthly participant-minute cap (5,000 when this was written). Show a clear message when media is unavailable; movement and chat must keep working.
- Check current free-tier sleeping or pausing rules for the realtime host and Supabase before launch.
- College networks may block WebRTC paths. Test early, in Phase 2.
- Phaser 4 and Colyseus 0.18 are recent: read current docs, not old tutorials.
