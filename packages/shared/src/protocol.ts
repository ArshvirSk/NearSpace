import { z } from "zod";
import {
  AVATAR_COUNT,
  CHAT_MAX_LENGTH,
  INVITE_CODE_REGEX,
  MAX_NAME_LENGTH,
  OFFICE_NAME_MAX_LENGTH,
} from "./constants";

export const directionSchema = z.enum(["up", "down", "left", "right"]);
export const statusSchema = z.enum(["free", "busy", "away"]);
export const inviteCodeSchema = z.string().regex(INVITE_CODE_REGEX);
export const officeNameSchema = z.string().trim().min(1).max(OFFICE_NAME_MAX_LENGTH);

/** Options a client passes when joining the office room. */
export const joinOptionsSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  avatarId: z
    .number()
    .int()
    .min(0)
    .max(AVATAR_COUNT - 1),
  /** Supabase access JWT (anonymous guest or signed-in owner). Required when Supabase auth is enabled. */
  accessToken: z.string().min(1).optional(),
  /** Office invite code being joined (used to resolve/verify the office on the server). */
  inviteCode: inviteCodeSchema.optional(),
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

export const statusMessageSchema = z.object({
  status: statusSchema,
});

export const chatMessageSchema = z.object({
  scope: z.enum(["office", "area"]),
  body: z.string().trim().min(1).max(CHAT_MAX_LENGTH),
});

export const ownerRemoveSchema = z.object({
  sessionId: z.string().min(1).max(64),
});

/** Message names, so client and server cannot drift apart. */
export const MSG = {
  move: "move",
  moveCorrect: "move:correct",
  status: "status",
  chat: "chat",
  chatNew: "chat:new",
  chatHistory: "chat:history",
  mediaToken: "media:token",
  shareRequest: "share:request",
  shareStop: "share:stop",
  shareGranted: "share:granted",
  shareDenied: "share:denied",
  ownerRemove: "owner:remove",
  removed: "removed",
  idle: "idle",
  activity: "activity",
  error: "error",
} as const;

export interface MoveCorrection {
  /** The epoch the client must use from now on. */
  epoch: number;
  x: number;
  y: number;
}

export interface ChatRecord {
  id: string;
  officeId: string;
  /** "office" for office-wide messages, or the areaId ("open", "room-a", "room-b"). */
  areaId: string;
  userId: string;
  displayName: string;
  body: string;
  createdAt: string;
}

export interface ChatHistoryPayload {
  scope: "office" | "area";
  areaId: string;
  messages: ChatRecord[];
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

export type ServerErrorCode =
  "media_unavailable" | "quota_exceeded" | "rate_limited" | "forbidden" | "chat_failed";

export interface ServerErrorPayload {
  code: ServerErrorCode;
  scope: "media" | "room" | "chat";
  message: string;
}

export interface RemovedPayload {
  reason: string;
}

export interface IdlePayload {
  reason: string;
}

export const mediaTokenRequestSchema = z.object({}).optional();
export const emptyMessageSchema = z.object({}).optional();

/** Generates a URL-safe random invite code (works in Node 22+ and browsers). */
export function generateInviteCode(length = 10): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

export type JoinOptions = z.infer<typeof joinOptionsSchema>;
export type MoveMessage = z.infer<typeof moveMessageSchema>;
export type StatusMessage = z.infer<typeof statusMessageSchema>;
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type OwnerRemoveMessage = z.infer<typeof ownerRemoveSchema>;
export type Status = z.infer<typeof statusSchema>;
export type Direction = z.infer<typeof directionSchema>;
