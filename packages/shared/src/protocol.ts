import { z } from "zod";
import { AVATAR_COUNT, CHAT_MAX_LENGTH, MAX_NAME_LENGTH } from "./constants";

export const directionSchema = z.enum(["up", "down", "left", "right"]);
export const statusSchema = z.enum(["free", "busy", "away"]);

/** Options a client passes when joining the office room. */
export const joinOptionsSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  avatarId: z
    .number()
    .int()
    .min(0)
    .max(AVATAR_COUNT - 1),
});

export const moveMessageSchema = z.object({
  seq: z.number().int().nonnegative(),
  /** Bumped by the client after each `move:correct`, so stale in-flight moves are ignored. */
  epoch: z.number().int().nonnegative(),
  x: z.number().finite(),
  y: z.number().finite(),
  direction: directionSchema,
  moving: z.boolean(),
});

export const chatMessageSchema = z.object({
  scope: z.enum(["office", "area"]),
  body: z.string().trim().min(1).max(CHAT_MAX_LENGTH),
});

/** Message names, so client and server cannot drift apart. */
export const MSG = {
  move: "move",
  moveCorrect: "move:correct",
  mediaToken: "media:token",
  shareRequest: "share:request",
  shareStop: "share:stop",
  shareGranted: "share:granted",
  shareDenied: "share:denied",
  error: "error",
} as const;

export interface MoveCorrection {
  /** The epoch the client must use from now on. */
  epoch: number;
  x: number;
  y: number;
}

export interface MediaTokenPayload {
  url: string;
  token: string;
  roomName: string;
  areaId: string;
  identity: string;
  expiresAt: number;
}

export interface ShareGrantedPayload {
  areaId: string;
}

export type ShareDenyReason = "area_busy" | "media_unavailable";

export interface ShareDeniedPayload {
  areaId: string;
  reason: ShareDenyReason;
  holderSessionId?: string;
  holderName?: string;
}

export type ServerErrorCode = "media_unavailable" | "quota_exceeded" | "rate_limited";

export interface ServerErrorPayload {
  code: ServerErrorCode;
  scope: "media" | "room";
  message: string;
}

export const mediaTokenRequestSchema = z.object({}).optional();
export const emptyMessageSchema = z.object({}).optional();

export type JoinOptions = z.infer<typeof joinOptionsSchema>;
export type MoveMessage = z.infer<typeof moveMessageSchema>;
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type Status = z.infer<typeof statusSchema>;
export type Direction = z.infer<typeof directionSchema>;
