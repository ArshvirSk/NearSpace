# Screens and design

## Routes
| Route | Content |
|---|---|
| `/` | One-line pitch, "Try the demo", "Create office", demo video |
| `/signin` | Owner sign-in |
| `/dashboard` | Owner's offices, copy or reset invite link |
| `/o/[inviteCode]` | Name, avatar, device check, then the office |

## Office screen
- Centre: the map, camera following your avatar.
- Top: video tiles of nearby people.
- Bottom bar: mic, camera, screen share, status, chat, leave.
- Right: collapsible chat and people list, with remove buttons for the owner.

## Map
One office, 32 px tiles: entrance, open desks, lounge, two private meeting rooms with visible doors. 6 to 8 preset avatars with 4-direction walking. Use only assets whose licence allows this; list them in CREDITS.md.

## States to design
Loading, permission denied, reconnecting, office full, invalid link, removed by owner, idle disconnect, media unavailable, small screen.

## Look
Calm, readable, dark and light interface. Always show whether your mic and camera are live, and who can hear you.
