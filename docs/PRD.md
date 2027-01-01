# Product requirements

## Goal
A stranger can open a link and understand the product within a minute. A team of about 10 can hold a real meeting in it without it breaking.

## Users
- **Owner:** creates an office, shares the invite link, removes people.
- **Guest:** opens the link, types a name, picks an avatar, joins. No account form.
- **Demo visitor:** a recruiter, usually alone.

## v1 features and acceptance criteria
| ID | Feature | Done when |
|---|---|---|
| F1 | Guest entry | From link to inside the office in under 4 actions |
| F2 | Device check | Preview mic and camera; denial shows how to fix it and still allows entry |
| F3 | Movement | WASD, arrows and click-to-move; walls block; others move smoothly |
| F4 | Proximity audio/video | Connects when near, fades with distance, no flicker at the edge |
| F5 | Private rooms | People outside cannot receive the media, even with a modified client |
| F6 | Screen share | One at a time per area; viewers can enlarge it |
| F7 | Text chat | Office-wide and current room; last 50 messages on join |
| F8 | Presence | Free, busy, away; busy blocks proximity connections |
| F9 | Reconnect | A network drop of under 30 s restores position and media without a refresh |
| F10 | Owner controls | Create office, remove a person, reset invite link |
| F11 | Limits | Max 15 per office; idle 10 min disconnects with a "rejoin" button |
| F12 | Demo office | Public office with a clearly labelled bot that plays audio louder as you approach |

## Out of scope for v1 (superseded where noted)
Custom avatar builder, mobile play, recording, AI notes, billing.
*(Note: Interactive floor/room editor, furniture interactions, seats, and minimap are now in scope and actively built.)*

## Success test
Five people on different networks, including college Wi-Fi and mobile data, meet for 30 minutes with no refreshes.

## Later
Opt-in AI meeting notes for private rooms.
