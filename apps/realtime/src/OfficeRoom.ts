import { Room, ServerError, type Client } from "@colyseus/core";
import {
  MAX_PEOPLE_PER_OFFICE,
  MEDIA_TOKEN_RATE_MAX,
  MEDIA_TOKEN_RATE_WINDOW_MS,
  MSG,
  OfficeState,
  PlayerState,
  RateLimiter,
  areaAt,
  createMoveBudget,
  emptyMessageSchema,
  isBoxBlocked,
  joinOptionsSchema,
  mediaTokenRequestSchema,
  moveMessageSchema,
  officeMap,
  validateMove,
  type JoinOptions,
  type MoveBudget,
  type MoveCorrection,
  type ServerErrorPayload,
  type ShareDeniedPayload,
  type ShareGrantedPayload,
} from "@nearspace/shared";
import { LiveKitMediaService, MediaServiceError, type MediaService } from "./media";

interface Motion {
  budget: MoveBudget;
  /** Moves tagged with an older epoch are dropped. Bumped on every correction. */
  epoch: number;
}

/** Picks a free spot at or near the spawn so two joiners do not stack on one pixel. */
function pickSpawn(taken: { x: number; y: number }[]) {
  const { x, y } = officeMap.spawn;
  for (let ring = 0; ring < 6; ring++) {
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const px = x + Math.cos(angle) * ring * 28;
      const py = y + Math.sin(angle) * ring * 28;
      const crowded = taken.some((t) => Math.hypot(t.x - px, t.y - py) < 24);
      if (!crowded && !isBoxBlocked(officeMap, px, py)) return { x: px, y: py };
    }
  }
  return { x, y };
}

export function createOfficeRoom(media: MediaService = new LiveKitMediaService(null)) {
  return class OfficeRoom extends Room<{ state: OfficeState }> {
    override maxClients = MAX_PEOPLE_PER_OFFICE;
    /** Offices are created explicitly, so an empty one must not vanish (and a full one must not fork). */
    override autoDispose = false;
    override state = new OfficeState();
    private motion = new Map<string, Motion>();
    private tokenLimiter = new RateLimiter(MEDIA_TOKEN_RATE_MAX, MEDIA_TOKEN_RATE_WINDOW_MS);
    /** Tracks which LiveKit area each session currently holds a token for, so we can evict on leave. */
    private activeMediaArea = new Map<string, string>();

    override onCreate(options?: { roomId?: string }) {
      if (options?.roomId) this.roomId = options.roomId;
      this.patchRate = 50;
      this.maxMessagesPerSecond = 40;

      this.onMessage(MSG.move, (client, raw: unknown) => {
        const player = this.state.players.get(client.sessionId);
        const motion = this.motion.get(client.sessionId);
        if (!player || !motion) return;

        const parsed = moveMessageSchema.safeParse(raw);
        if (!parsed.success) return; // malformed: ignore
        const msg = parsed.data;
        if (msg.epoch !== motion.epoch) return; // stale, sent before our last correction

        const result = validateMove(
          officeMap,
          motion.budget,
          { x: player.x, y: player.y },
          { x: msg.x, y: msg.y },
          Date.now(),
        );
        if (!result.ok) {
          motion.epoch += 1;
          const fix: MoveCorrection = { epoch: motion.epoch, x: player.x, y: player.y };
          client.send(MSG.moveCorrect, fix);
          console.log(`move rejected session=${client.sessionId} reason=${result.reason}`);
          return;
        }
        const prevArea = player.areaId;
        const nextArea = areaAt(officeMap, msg.x, msg.y);
        player.x = msg.x;
        player.y = msg.y;
        player.direction = msg.direction;
        player.moving = msg.moving;
        player.areaId = nextArea;

        if (nextArea !== prevArea) {
          this.releaseShare(client.sessionId, player.userId, prevArea, false);
          this.evictMedia(client.sessionId, player.userId, prevArea);
        }
      });

      this.onMessage(MSG.shareRequest, async (client, raw: unknown) => {
        const parsed = emptyMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;

        const areaId = player.areaId;
        const holder = this.state.shares.get(areaId);
        if (holder && String(holder) !== client.sessionId) {
          const holderSessionId = String(holder);
          const holderPlayer = this.state.players.get(holderSessionId);
          const denied: ShareDeniedPayload = {
            areaId,
            reason: "area_busy",
            holderSessionId,
            holderName: holderPlayer?.name,
          };
          client.send(MSG.shareDenied, denied);
          return;
        }
        if (holder && String(holder) === client.sessionId) {
          const granted: ShareGrantedPayload = { areaId };
          client.send(MSG.shareGranted, granted);
          return;
        }
        if (!media.isConfigured()) {
          const denied: ShareDeniedPayload = { areaId, reason: "media_unavailable" };
          client.send(MSG.shareDenied, denied);
          return;
        }

        // Claim synchronously before awaiting so simultaneous requests cannot both win.
        this.state.shares.set(areaId, client.sessionId);
        const identity = player.userId;
        try {
          await media.setScreenShareAllowed({
            officeId: this.roomId,
            areaId,
            identity,
            allowed: true,
          });
        } catch {
          if (String(this.state.shares.get(areaId) ?? "") === client.sessionId) {
            this.state.shares.delete(areaId);
          }
          const denied: ShareDeniedPayload = { areaId, reason: "media_unavailable" };
          client.send(MSG.shareDenied, denied);
          console.log(
            `share denied office=${this.roomId} area=${areaId} session=${client.sessionId} reason=media_unavailable`,
          );
          return;
        }

        // Re-check after async permission grant in case the player left or moved areas.
        const current = this.state.players.get(client.sessionId);
        if (
          !current ||
          current.areaId !== areaId ||
          String(this.state.shares.get(areaId) ?? "") !== client.sessionId
        ) {
          this.releaseShare(client.sessionId, identity, areaId, current?.areaId === areaId);
          return;
        }
        const granted: ShareGrantedPayload = { areaId };
        client.send(MSG.shareGranted, granted);
        console.log(
          `share started office=${this.roomId} area=${areaId} session=${client.sessionId}`,
        );
      });

      this.onMessage(MSG.shareStop, (client, raw: unknown) => {
        const parsed = emptyMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;
        this.releaseShare(client.sessionId, player.userId, player.areaId, true);
      });

      this.onMessage(MSG.mediaToken, async (client, raw: unknown) => {
        const parsed = mediaTokenRequestSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;

        if (!this.tokenLimiter.allow(client.sessionId)) {
          const err: ServerErrorPayload = {
            code: "rate_limited",
            scope: "media",
            message: "Too many media requests. Please wait a moment.",
          };
          client.send(MSG.error, err);
          console.log(`media token rate-limited session=${client.sessionId}`);
          return;
        }

        const requestedArea = player.areaId;
        const identity = player.userId;
        const prevMediaArea = this.activeMediaArea.get(client.sessionId);
        if (prevMediaArea && prevMediaArea !== requestedArea) {
          this.evictMedia(client.sessionId, identity, prevMediaArea);
        }

        try {
          const payload = await media.issueToken({
            officeId: this.roomId,
            areaId: requestedArea,
            identity,
            name: player.name,
            allowScreenShare:
              String(this.state.shares.get(requestedArea) ?? "") === client.sessionId,
          });
          // Re-check after async signing: if the player left or moved to another area, drop the token.
          const current = this.state.players.get(client.sessionId);
          if (!current || current.areaId !== requestedArea) {
            void media.removeParticipant({
              officeId: this.roomId,
              areaId: requestedArea,
              identity,
            });
            return;
          }
          this.activeMediaArea.set(client.sessionId, requestedArea);
          client.send(MSG.mediaToken, payload);
          console.log(
            `media token issued office=${this.roomId} area=${requestedArea} session=${client.sessionId}`,
          );
        } catch (err) {
          const errorPayload: ServerErrorPayload =
            err instanceof MediaServiceError
              ? { code: err.code, scope: "media", message: err.message }
              : {
                  code: "media_unavailable",
                  scope: "media",
                  message: "Audio and video are currently unavailable. Movement still works.",
                };
          client.send(MSG.error, errorPayload);
          console.log(
            `media token failed office=${this.roomId} area=${requestedArea} session=${client.sessionId} code=${errorPayload.code}`,
          );
        }
      });
    }

    private evictMedia(sessionId: string, identity: string, areaId: string) {
      if (this.activeMediaArea.get(sessionId) === areaId) {
        this.activeMediaArea.delete(sessionId);
      }
      void media.removeParticipant({ officeId: this.roomId, areaId, identity });
      console.log(`media evict office=${this.roomId} area=${areaId} session=${sessionId}`);
    }

    private releaseShare(
      sessionId: string,
      identity: string,
      areaId: string,
      revokeRemote: boolean,
    ) {
      if (String(this.state.shares.get(areaId) ?? "") !== sessionId) return;
      this.state.shares.delete(areaId);
      if (revokeRemote) {
        void media
          .setScreenShareAllowed({ officeId: this.roomId, areaId, identity, allowed: false })
          .catch(() => {});
      }
      console.log(`share stopped office=${this.roomId} area=${areaId} session=${sessionId}`);
    }

    /** Validates the join options before a seat is used. */
    override onAuth(_client: Client, options: unknown): JoinOptions {
      const parsed = joinOptionsSchema.safeParse(options);
      if (!parsed.success) throw new ServerError(400, "invalid_join_options");
      return parsed.data;
    }

    override onJoin(client: Client, _options: unknown, auth: JoinOptions) {
      const taken = [...this.state.players.values()].map((p) => ({ x: p.x, y: p.y }));
      const spot = pickSpawn(taken);
      const player = new PlayerState();
      player.userId = client.sessionId; // replaced by the Supabase user id in Phase 4
      player.name = auth.name;
      player.avatarId = auth.avatarId;
      player.x = spot.x;
      player.y = spot.y;
      player.areaId = areaAt(officeMap, spot.x, spot.y);
      this.state.players.set(client.sessionId, player);
      this.motion.set(client.sessionId, { budget: createMoveBudget(Date.now()), epoch: 0 });
      console.log(`join session=${client.sessionId} people=${this.state.players.size}`);
    }

    override onLeave(client: Client, code?: number) {
      const player = this.state.players.get(client.sessionId);
      for (const [areaId, holder] of [...this.state.shares.entries()]) {
        if (String(holder) === client.sessionId) {
          this.releaseShare(client.sessionId, player?.userId ?? client.sessionId, areaId, false);
        }
      }
      const activeArea = this.activeMediaArea.get(client.sessionId);
      if (player && activeArea) {
        this.evictMedia(client.sessionId, player.userId, activeArea);
      }
      this.tokenLimiter.delete(client.sessionId);
      this.state.players.delete(client.sessionId);
      this.motion.delete(client.sessionId);
      console.log(`leave session=${client.sessionId} code=${code ?? "n/a"}`);
    }
  };
}

export const OfficeRoom = createOfficeRoom();
