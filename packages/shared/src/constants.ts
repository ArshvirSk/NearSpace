/** Tunable numbers shared by web and realtime. Never duplicate these elsewhere. */
export const TILE_SIZE = 32;

/** Open-floor proximity: connect inside CONNECT_RADIUS, drop beyond DISCONNECT_RADIUS (hysteresis). */
export const CONNECT_RADIUS = 160;
export const DISCONNECT_RADIUS = 200;
export const MAX_VIDEO_TILES = 6;

/** Clients send movement at most this many times per second. */
export const MOVE_SEND_HZ = 15;

export const MAX_PEOPLE_PER_OFFICE = 15;
export const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
export const RECONNECT_WINDOW_S = 30;

export const CHAT_MAX_LENGTH = 500;
export const CHAT_HISTORY_ON_JOIN = 50;
