import {
  MEDIA_TOKEN_TTL_S,
  livekitRoomName,
  type MediaTokenPayload,
  type ServerErrorCode,
} from "@nearspace/shared";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";

const BASE_PUBLISH_SOURCES: TrackSource[] = [TrackSource.CAMERA, TrackSource.MICROPHONE];
const SHARE_PUBLISH_SOURCES: TrackSource[] = [
  TrackSource.CAMERA,
  TrackSource.MICROPHONE,
  TrackSource.SCREEN_SHARE,
  TrackSource.SCREEN_SHARE_AUDIO,
];

export interface IssueTokenInput {
  officeId: string;
  areaId: string;
  identity: string;
  name: string;
  canPublish?: boolean;
  allowScreenShare?: boolean;
}

export interface RemoveParticipantInput {
  officeId: string;
  areaId: string;
  identity: string;
}

export interface SetScreenShareInput {
  officeId: string;
  areaId: string;
  identity: string;
  allowed: boolean;
}

export interface SetPublishPermissionsInput {
  officeId: string;
  areaId: string;
  identity: string;
  canPublish: boolean;
  allowScreenShare?: boolean;
}

export interface MediaService {
  isConfigured(): boolean;
  issueToken(input: IssueTokenInput): Promise<MediaTokenPayload>;
  removeParticipant(input: RemoveParticipantInput): Promise<void>;
  setScreenShareAllowed(input: SetScreenShareInput): Promise<void>;
  setPublishPermissions?(input: SetPublishPermissionsInput): Promise<void>;
}

export class MediaServiceError extends Error {
  constructor(
    public readonly code: ServerErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "MediaServiceError";
  }
}

export interface LiveKitConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
}

/** Converts ws(s):// host URL to http(s):// for RoomServiceClient's Twirp API. */
export function livekitHttpUrl(wsUrl: string): string {
  return wsUrl.replace(/^wss:/, "https:").replace(/^ws:/, "http:");
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes("quota") || msg.includes("402") || msg.includes("limit exceeded");
}

function isNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes("not found") || msg.includes("404") || msg.includes("does not exist");
}

export class LiveKitMediaService implements MediaService {
  private readonly roomService: RoomServiceClient | null;

  constructor(private readonly config: LiveKitConfig | null) {
    this.roomService = config
      ? new RoomServiceClient(livekitHttpUrl(config.url), config.apiKey, config.apiSecret)
      : null;
  }

  isConfigured(): boolean {
    return this.config !== null;
  }

  async issueToken(input: IssueTokenInput): Promise<MediaTokenPayload> {
    if (!this.config) {
      throw new MediaServiceError(
        "media_unavailable",
        "Audio and video are not configured. Movement still works.",
      );
    }
    const roomName = livekitRoomName(input.officeId, input.areaId);
    const expiresAt = Date.now() + MEDIA_TOKEN_TTL_S * 1000;
    try {
      const at = new AccessToken(this.config.apiKey, this.config.apiSecret, {
        identity: input.identity,
        name: input.name,
        ttl: MEDIA_TOKEN_TTL_S,
      });
      const canPublish = input.canPublish !== false;
      const sources = !canPublish
        ? []
        : input.allowScreenShare
          ? SHARE_PUBLISH_SOURCES
          : BASE_PUBLISH_SOURCES;
      at.addGrant({
        roomJoin: true,
        room: roomName,
        canPublish,
        canPublishSources: sources,
        canSubscribe: true,
        // Text chat flows over Colyseus (validated + persisted), not LiveKit data channels.
        canPublishData: false,
      });
      const token = await at.toJwt();
      return {
        url: this.config.url,
        token,
        roomName,
        areaId: input.areaId,
        identity: input.identity,
        expiresAt,
        canPublish,
      };
    } catch (err) {
      const code = isQuotaError(err) ? "quota_exceeded" : "media_unavailable";
      const message =
        code === "quota_exceeded"
          ? "Audio and video quota reached. Movement still works."
          : "Audio and video are currently unavailable. Movement still works.";
      throw new MediaServiceError(code, message);
    }
  }

  async removeParticipant(input: RemoveParticipantInput): Promise<void> {
    if (!this.roomService) return;
    const roomName = livekitRoomName(input.officeId, input.areaId);
    try {
      await this.roomService.removeParticipant(roomName, input.identity);
    } catch (err) {
      if (isNotFoundError(err)) return;
      // Log metadata only — never tokens or media.
      console.log(`media remove failed office=${input.officeId} area=${input.areaId}`);
    }
  }

  async setScreenShareAllowed(input: SetScreenShareInput): Promise<void> {
    if (!this.roomService) {
      throw new MediaServiceError("media_unavailable", "Audio and video are not configured.");
    }
    const roomName = livekitRoomName(input.officeId, input.areaId);
    try {
      await this.roomService.updateParticipant(roomName, input.identity, {
        permission: {
          canPublish: true,
          canSubscribe: true,
          canPublishData: false,
          canPublishSources: input.allowed ? SHARE_PUBLISH_SOURCES : BASE_PUBLISH_SOURCES,
        },
      });
    } catch (err) {
      // Revoking a participant who already disconnected is a harmless no-op.
      if (!input.allowed && isNotFoundError(err)) return;
      throw new MediaServiceError(
        "media_unavailable",
        "Could not update screen share permission right now.",
      );
    }
  }

  async setPublishPermissions(input: SetPublishPermissionsInput): Promise<void> {
    if (!this.roomService) return;
    const roomName = livekitRoomName(input.officeId, input.areaId);
    const sources = !input.canPublish
      ? []
      : input.allowScreenShare
        ? SHARE_PUBLISH_SOURCES
        : BASE_PUBLISH_SOURCES;
    try {
      await this.roomService.updateParticipant(roomName, input.identity, {
        permission: {
          canPublish: input.canPublish,
          canSubscribe: true,
          canPublishData: false,
          canPublishSources: sources,
        },
      });
    } catch (err) {
      if (isNotFoundError(err)) return;
      console.log(
        `media publish permission update failed office=${input.officeId} area=${input.areaId}`,
      );
    }
  }
}
