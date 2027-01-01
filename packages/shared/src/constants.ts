/** Tunable numbers shared by web and realtime. Never duplicate these elsewhere. */
export const TILE_SIZE = 32;

/** Open-floor proximity: connect inside CONNECT_RADIUS, drop beyond DISCONNECT_RADIUS (hysteresis). */
export const CONNECT_RADIUS = 160;
export const DISCONNECT_RADIUS = 200;
/** Full audio volume inside this distance; fades linearly down to 0 at DISCONNECT_RADIUS. */
export const FULL_VOLUME_RADIUS = 40;
export const MAX_VIDEO_TILES = 6;

/** Short-lived LiveKit access tokens. */
export const MEDIA_TOKEN_TTL_S = 120;
/** Rate limit for media:token requests per session. */
export const MEDIA_TOKEN_RATE_MAX = 5;
export const MEDIA_TOKEN_RATE_WINDOW_MS = 10_000;
export const LIVEKIT_ROOM_PREFIX = "ns";

/** Clients send movement at most this many times per second. */
export const MOVE_SEND_HZ = 15;
/** Walking speed in px/s. The server allows PLAYER_SPEED * SPEED_TOLERANCE. */
export const PLAYER_SPEED = 180;
export const SPEED_TOLERANCE = 1.25;
/** The avatar's collision box is a square of side 2 * PLAYER_HALF_SIZE, centred on (x, y). */
export const PLAYER_HALF_SIZE = 10;
/** Unused travel allowance is capped to this many ms of walking (absorbs network jitter). */
export const MOVE_BUDGET_MAX_MS = 500;
/** The server shrinks the collision box by this many px so client sliding never gets rejected. */
export const SERVER_COLLISION_SLACK = 2;

export const AVATAR_COUNT = 14;
export const AVATAR_FRAMES = 16;
export const MAX_NAME_LENGTH = 24;

export const MAX_PEOPLE_HARD_CAP = 40;
export const TEMPLATE_MAX_PEOPLE = {
  studio: 10,
  company: 30,
  campus: 40,
} as const;
export const MAX_PEOPLE_PER_OFFICE = TEMPLATE_MAX_PEOPLE.company;
export const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
export const RECONNECT_WINDOW_S = 30;

export const CHAT_MAX_LENGTH = 500;
export const CHAT_HISTORY_ON_JOIN = 50;
export const CHAT_RATE_MAX = 5;
export const CHAT_RATE_WINDOW_MS = 5_000;

export const OFFICE_NAME_MAX_LENGTH = 80;
export const TEAM_NAME_MAX_LENGTH = 40;
export const INVITE_CODE_REGEX = /^[A-Za-z0-9_-]{4,64}$/;
export const TEAM_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const TEAM_INVITE_TOKEN_REGEX = /^[A-Za-z0-9_-]{12,64}$/;

/** Local Web Audio bot placed in the public demo office (straight north of spawn, just outside 160 px). */
export const DEMO_BOT = {
  id: "demo-bot",
  name: "Alex (Demo Bot)",
  avatarId: 6,
  x: 23.5 * TILE_SIZE,
  y: 22 * TILE_SIZE,
  areaId: "open",
} as const;
