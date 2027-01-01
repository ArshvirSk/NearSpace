import { z } from "zod";
import {
  AVATAR_COUNT,
  CHAT_MAX_LENGTH,
  INVITE_CODE_REGEX,
  MAX_NAME_LENGTH,
  OFFICE_NAME_MAX_LENGTH,
  TEAM_INVITE_TOKEN_REGEX,
  TEAM_NAME_MAX_LENGTH,
  TEAM_SLUG_REGEX,
} from "./constants";
import type { FloorData } from "./floorData";
import type { LayoutConfig } from "./templates";

export const directionSchema = z.enum(["up", "down", "left", "right"]);
export const statusSchema = z.enum(["free", "busy", "away"]);
export const templateIdSchema = z.enum(["studio", "company", "campus"]);
export const floorThemeSchema = z.enum(["warm", "slate", "studio"]);
export const accessModeSchema = z.enum(["everyone", "team_only"]);
export const inviteCodeSchema = z.string().regex(INVITE_CODE_REGEX);
export const teamSlugSchema = z.string().regex(TEAM_SLUG_REGEX);
export const teamInviteTokenSchema = z.string().regex(TEAM_INVITE_TOKEN_REGEX);
export const officeNameSchema = z.string().trim().min(1).max(OFFICE_NAME_MAX_LENGTH);

/** Public, safe team metadata sent to clients (NEVER includes invite_token). */
export interface PublicTeamInfo {
  id: string;
  name: string;
  slug: string;
  color: string;
  isClosed: boolean;
  accessMode: "everyone" | "team_only";
}

/** Remembered member profile for a user inside a specific office. */
export interface MemberProfile {
  officeId: string;
  userId: string;
  displayName: string;
  avatarId: number;
  teamId: string | null;
  role: "owner" | "admin" | "member";
  lastSeen: string;
}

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
  /** Optional open-team slug preselected from `?team=...` (never grants access to team_only teams). */
  teamSlug: teamSlugSchema.optional(),
  /** Explicit team id chosen by the member (validated server-side against accessMode & token). */
  teamId: z.string().min(1).max(64).optional(),
  /** Separate secret token required to self-join a `team_only` team. */
  teamInviteToken: teamInviteTokenSchema.optional(),
});

/** In-office profile update (name, avatar, or team). Server enforces team_only rules. */
export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH).optional(),
  avatarId: z
    .number()
    .int()
    .min(0)
    .max(AVATAR_COUNT - 1)
    .optional(),
  teamId: z.string().min(1).max(64).nullable().optional(),
  teamInviteToken: teamInviteTokenSchema.optional(),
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

export const ANNOUNCEMENTS_CHANNEL_ID = "ch-announcements" as const;
export const GENERAL_CHANNEL_ID = "office" as const;

export function teamChannelId(slug: string): string {
  return `ch-team-${slug}`;
}

export function dmAreaKey(userIdA: string, userIdB: string): string {
  const [a, b] = [userIdA, userIdB].sort();
  return `dm:${a}:${b}`;
}

export const chatMessageSchema = z.object({
  scope: z.enum(["office", "area", "channel", "dm"]),
  channelId: z
    .string()
    .regex(/^[a-z0-9_-]{1,64}$/)
    .optional(),
  targetUserId: z.string().min(1).max(64).optional(),
  body: z.string().trim().min(1).max(CHAT_MAX_LENGTH),
});

export const chatLoadSchema = z.object({
  scope: z.enum(["office", "area", "channel", "dm"]),
  channelId: z
    .string()
    .regex(/^[a-z0-9_-]{1,64}$/)
    .optional(),
  targetUserId: z.string().min(1).max(64).optional(),
});

export const ownerRemoveSchema = z.object({
  sessionId: z.string().min(1).max(64),
});

export const ownerTeamCreateSchema = z.object({
  name: z.string().trim().min(1).max(TEAM_NAME_MAX_LENGTH),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  isClosed: z.boolean().optional(),
  accessMode: accessModeSchema.optional(),
  slotId: z.string().min(1).max(48).nullable().optional(),
});

export const ownerTeamUpdateSchema = z.object({
  teamId: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(TEAM_NAME_MAX_LENGTH).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  isClosed: z.boolean().optional(),
  accessMode: accessModeSchema.optional(),
  slotId: z.string().min(1).max(48).nullable().optional(),
});

export const ownerTeamDeleteSchema = z.object({
  teamId: z.string().min(1).max(64),
});

export const ownerSlotUpdateSchema = z.object({
  slotId: z.string().min(1).max(48),
  name: z.string().trim().min(1).max(48).optional(),
  spaceType: z
    .enum([
      "team",
      "meeting_small",
      "meeting_large",
      "focus",
      "lounge",
      "cafeteria",
      "town_hall",
      "reception",
    ])
    .optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  teamId: z.string().min(1).max(64).nullable().optional(),
  isClosed: z.boolean().optional(),
  accessMode: accessModeSchema.optional(),
});

export const ownerAssignTeamSchema = z.object({
  sessionId: z.string().min(1).max(64),
  teamId: z.string().min(1).max(64).nullable(),
});

export const ownerSpeakerSetSchema = z.object({
  sessionId: z.string().min(1).max(64),
  isSpeaker: z.boolean(),
});

export const ownerEntrySetSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

export interface FloorPublishedPayload {
  ok: boolean;
  error?: string;
}

export interface EditorLockPayload {
  holderSessionId: string | null;
  holderName: string | null;
  expiresAt: number | null;
}

export const knockRequestSchema = z.object({
  slotId: z.string().min(1).max(48),
});

export const knockRespondSchema = z.object({
  knockId: z.string().min(1).max(64),
  admit: z.boolean(),
});

export const postureSchema = z.enum(["stand", "sit", "type", "coffee"]);
export type Posture = z.infer<typeof postureSchema>;

export const emoteSchema = z.enum([
  "",
  "wave",
  "clap",
  "thumbs_up",
  "heart",
  "raise_hand",
  "dance",
]);
export type Emote = z.infer<typeof emoteSchema>;

export const postureMessageSchema = z.object({
  posture: postureSchema,
  direction: directionSchema.optional(),
});

export const emoteMessageSchema = z.object({
  emote: emoteSchema,
  targetSessionId: z.string().min(1).max(64).optional(),
});

export const speakingMessageSchema = z.object({
  level: z.number().int().min(0).max(100),
});

/** Message names, so client and server cannot drift apart. */
export const MSG = {
  move: "move",
  moveCorrect: "move:correct",
  status: "status",
  chat: "chat",
  chatLoad: "chat:load",
  chatNew: "chat:new",
  chatHistory: "chat:history",
  mediaToken: "media:token",
  shareRequest: "share:request",
  shareStop: "share:stop",
  shareGranted: "share:granted",
  shareDenied: "share:denied",
  ownerRemove: "owner:remove",
  ownerTeamCreate: "owner:team:create",
  ownerTeamUpdate: "owner:team:update",
  ownerTeamDelete: "owner:team:delete",
  ownerSlotUpdate: "owner:slot:update",
  ownerAssignTeam: "owner:assign:team",
  ownerSpeakerSet: "owner:speaker:set",
  ownerEntrySet: "owner:entry:set",
  floorPublish: "floor:publish",
  floorPublished: "floor:published",
  editorLockAcquire: "editor:lock:acquire",
  editorLockRelease: "editor:lock:release",
  editorLockState: "editor:lock:state",
  officeConfig: "office:config",
  knockRequest: "knock:request",
  knockIncoming: "knock:incoming",
  knockRespond: "knock:respond",
  knockResult: "knock:result",
  posture: "posture",
  seatClaim: "seat:claim",
  seatLeave: "seat:leave",
  seatDenied: "seat:denied",
  objectInteract: "object:interact",
  objectDenied: "object:denied",
  emote: "emote",
  speaking: "speaking",
  waveReceived: "wave:received",
  profileUpdate: "profile:update",
  profileUpdated: "profile:updated",
  removed: "removed",
  idle: "idle",
  activity: "activity",
  error: "error",
} as const;

export interface OfficeConfigPayload {
  templateId: TemplateId;
  floorTheme: FloorTheme;
  teams: PublicTeamInfo[];
  layoutConfig: LayoutConfig;
}

export interface KnockIncomingPayload {
  knockId: string;
  slotId: string;
  slotName: string;
  fromSessionId: string;
  fromName: string;
}

export type KnockStatus = "pending" | "admitted" | "declined" | "timeout" | "empty" | "not_allowed";

export interface KnockResultPayload {
  knockId?: string;
  slotId: string;
  slotName: string;
  status: KnockStatus;
  message: string;
}

export interface WaveReceivedPayload {
  fromSessionId: string;
  fromName: string;
}

export const seatClaimSchema = z.object({
  seatId: z.string().min(1).max(64),
});

export type SeatDenyReason = "taken" | "too_far" | "restricted" | "not_found";

export interface SeatDeniedPayload {
  seatId: string;
  reason: SeatDenyReason;
  occupantName?: string;
}

export const objectInteractSchema = z.object({
  objectId: z.string().min(1).max(64),
  action: z.string().min(1).max(32),
  payload: z.string().max(2000).optional(),
});

export type ObjectDenyReason = "busy" | "too_far" | "cooldown" | "not_found";

export interface ObjectDeniedPayload {
  objectId: string;
  reason: ObjectDenyReason;
  holderName?: string;
}

export interface ProfileUpdatedPayload {
  name: string;
  avatarId: number;
  teamId: string | null;
}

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
  scope: "office" | "area" | "channel" | "dm";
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
  /** False for non-speaker listeners inside a Town Hall. */
  canPublish?: boolean;
}

export interface ShareGrantedPayload {
  areaId: string;
}

export type ShareDenyReason = "area_busy" | "media_unavailable" | "not_speaker" | "focus_zone";

export interface ShareDeniedPayload {
  areaId: string;
  reason: ShareDenyReason;
  holderSessionId?: string;
  holderName?: string;
}

export type ServerErrorCode =
  | "media_unavailable"
  | "quota_exceeded"
  | "rate_limited"
  | "forbidden"
  | "team_forbidden"
  | "focus_zone"
  | "chat_failed";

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
export type ProfileUpdateMessage = z.infer<typeof profileUpdateSchema>;
export type MoveMessage = z.infer<typeof moveMessageSchema>;
export type StatusMessage = z.infer<typeof statusMessageSchema>;
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type ChatLoadMessage = z.infer<typeof chatLoadSchema>;
export type OwnerRemoveMessage = z.infer<typeof ownerRemoveSchema>;
export type OwnerTeamCreateMessage = z.infer<typeof ownerTeamCreateSchema>;
export type OwnerTeamUpdateMessage = z.infer<typeof ownerTeamUpdateSchema>;
export type OwnerTeamDeleteMessage = z.infer<typeof ownerTeamDeleteSchema>;
export type OwnerSlotUpdateMessage = z.infer<typeof ownerSlotUpdateSchema>;
export type OwnerAssignTeamMessage = z.infer<typeof ownerAssignTeamSchema>;
export type OwnerSpeakerSetMessage = z.infer<typeof ownerSpeakerSetSchema>;
export type { FloorData };
export type KnockRequestMessage = z.infer<typeof knockRequestSchema>;
export type KnockRespondMessage = z.infer<typeof knockRespondSchema>;
export type SeatClaimMessage = z.infer<typeof seatClaimSchema>;
export type ObjectInteractMessage = z.infer<typeof objectInteractSchema>;
export type Status = z.infer<typeof statusSchema>;
export type Direction = z.infer<typeof directionSchema>;
export type TemplateId = z.infer<typeof templateIdSchema>;
export type FloorTheme = z.infer<typeof floorThemeSchema>;
export type AccessMode = z.infer<typeof accessModeSchema>;
