# Data model and protocol

## Tables
- `offices`: id, owner_id, name, invite_code (unique, random), is_demo, created_at
- `messages`: id, office_id, area_id, user_id, display_name, body (max 500), created_at
- `blocked_users`: office_id, user_id, created_at

RLS: owners read and write their own offices. Clients cannot read or write `messages` or `blocked_users`; the realtime server does that.

A removed guest can return with a new anonymous identity, so removal should prompt the owner to reset the invite link.

## Room state (Colyseus)
`players[sessionId]`: userId, name, avatarId, x, y, direction, moving, status, areaId, isOwner

## Client to server
| Message | Payload |
|---|---|
| `move` | seq, x, y, direction, moving |
| `status` | free, busy or away |
| `chat` | scope (office or area), body |
| `media:token` | none (server uses the avatar's area) |
| `share:request` / `share:stop` | none |
| `owner:remove` | sessionId |

## Server to client
`move:correct`, `chat:new`, `chat:history`, `media:token`, `share:granted`, `share:denied`, `removed`, `idle`, `error(code)`

Rate limit `chat` and `media:token`. Re-check ownership on every owner action.
