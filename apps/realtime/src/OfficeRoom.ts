import { Room, ServerError, type Client } from "@colyseus/core";
import {
  ANNOUNCEMENTS_CHANNEL_ID,
  CHAT_HISTORY_ON_JOIN,
  CHAT_RATE_MAX,
  CHAT_RATE_WINDOW_MS,
  EMPTY_LAYOUT_CONFIG,
  IDLE_TIMEOUT_MS,
  MAX_PEOPLE_HARD_CAP,
  MAX_PEOPLE_PER_OFFICE,
  MEDIA_TOKEN_RATE_MAX,
  MEDIA_TOKEN_RATE_WINDOW_MS,
  MSG,
  OBJECT_SPECS,
  ObjectState,
  OfficeState,
  PlayerState,
  RECONNECT_WINDOW_S,
  RateLimiter,
  TEMPLATE_DEFINITIONS,
  applyClosedSlotWalls,
  canEnterSlot,
  chatLoadSchema,
  chatMessageSchema,
  compileFloorData,
  createMoveBudget,
  dmAreaKey,
  effectiveAreaAt,
  emoteMessageSchema,
  emptyMessageSchema,
  findTeamSpawnPoint,
  floorDataFromTemplate,
  floorPublishSchema,
  isBoxBlocked,
  joinOptionsSchema,
  knockRequestSchema,
  knockRespondSchema,
  mediaTokenRequestSchema,
  moveMessageSchema,
  objectInteractSchema,
  ownerAssignTeamSchema,
  ownerEntrySetSchema,
  ownerRemoveSchema,
  ownerSlotUpdateSchema,
  ownerSpeakerSetSchema,
  ownerTeamCreateSchema,
  ownerTeamDeleteSchema,
  ownerTeamUpdateSchema,
  parseLayoutConfig,
  postureMessageSchema,
  profileUpdateSchema,
  resolveOfficeSlots,
  seatClaimSchema,
  slotAt,
  speakingMessageSchema,
  statusMessageSchema,
  validateFloorDraft,
  validateMove,
  type ChatHistoryPayload,
  type ChatRecord,
  type EditorLockPayload,
  type FloorPublishedPayload,
  type WaveReceivedPayload,
  type FloorTheme,
  type IdlePayload,
  type KnockIncomingPayload,
  type KnockResultPayload,
  type LayoutConfig,
  type MoveBudget,
  type MoveCorrection,
  type ObjectDeniedPayload,
  type OfficeConfigPayload,
  type OfficeMap,
  type ProfileUpdatedPayload,
  type RemovedPayload,
  type SeatDeniedPayload,
  type ServerErrorPayload,
  type ShareDeniedPayload,
  type ShareGrantedPayload,
  type TemplateId,
} from "@nearspace/shared";
import { LiveKitMediaService, MediaServiceError, type MediaService } from "./media";
import {
  InMemoryDataStore,
  canJoinTeam,
  toPublicTeam,
  type DataStore,
  type TeamRecord,
} from "./store";

interface Motion {
  budget: MoveBudget;
  /** Moves tagged with an older epoch are dropped. Bumped on every correction. */
  epoch: number;
}

interface VerifiedAuth {
  name: string;
  avatarId: number;
  teamId: string | null;
  userId: string;
  isOwner: boolean;
  isAdmin: boolean;
  isAnonymous: boolean;
}

export interface OfficeRoomCreateOptions {
  roomId?: string;
  officeId?: string;
  ownerId?: string | null;
  isDemo?: boolean;
  maxPeople?: number;
  templateId?: TemplateId;
  floorTheme?: FloorTheme;
  layoutConfig?: LayoutConfig;
}

/** Picks a free spot at or near `target` so two joiners do not stack on one pixel. */
function pickSpawnNear(
  map: OfficeMap,
  target: { x: number; y: number },
  taken: { x: number; y: number }[],
) {
  const { x, y } = target;
  for (let ring = 0; ring < 6; ring++) {
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const px = x + Math.cos(angle) * ring * 28;
      const py = y + Math.sin(angle) * ring * 28;
      const crowded = taken.some((t) => Math.hypot(t.x - px, t.y - py) < 24);
      if (!crowded && !isBoxBlocked(map, px, py)) return { x: px, y: py };
    }
  }
  if (!isBoxBlocked(map, x, y)) return { x, y };
  return { x: map.spawn.x, y: map.spawn.y };
}

export interface OfficeRoomLimits {
  idleTimeoutMs?: number;
  idleCheckMs?: number;
  reconnectWindowS?: number;
  maxPeople?: number;
}

export function createOfficeRoom(
  media: MediaService = new LiveKitMediaService(null),
  store: DataStore = new InMemoryDataStore(false),
  limits: OfficeRoomLimits = {},
) {
  const idleTimeoutMs = limits.idleTimeoutMs ?? IDLE_TIMEOUT_MS;
  const idleCheckMs = limits.idleCheckMs ?? 30_000;
  const reconnectWindowS = limits.reconnectWindowS ?? RECONNECT_WINDOW_S;
  const defaultMaxPeople = Math.max(
    1,
    Math.min(MAX_PEOPLE_HARD_CAP, limits.maxPeople ?? MAX_PEOPLE_PER_OFFICE),
  );

  return class OfficeRoom extends Room<{ state: OfficeState }> {
    override maxClients = defaultMaxPeople;
    /** Offices are created explicitly, so an empty one must not vanish (and a full one must not fork). */
    override autoDispose = false;
    override state = new OfficeState();
    private officeId = "main";
    private ownerId: string | null = null;
    private isDemo = false;
    private templateId: TemplateId = "company";
    private floorTheme: FloorTheme = "warm";
    private layoutConfig: LayoutConfig = { slots: {} };
    private teamsCache: TeamRecord[] = [];
    private authBySession = new Map<string, VerifiedAuth>();
    private motion = new Map<string, Motion>();
    private lastActivity = new Map<string, number>();
    /** Sessions explicitly kicked (removed or idle) must not be allowed to auto-reconnect. */
    private forcedDisconnects = new Set<string>();
    /** Tracks in-flight `allowReconnection` handles so a reload/rejoin evicts the stale seat immediately. */
    private pendingReconnections = new Map<string, ReturnType<Room["allowReconnection"]>>();
    /** Temporary door passes granted when an insider admits a knocker to a closed room. */
    private admittedPasses = new Map<string, Set<string>>();
    private pendingKnocks = new Map<
      string,
      {
        knockId: string;
        slotId: string;
        slotName: string;
        knockerSessionId: string;
        timer: ReturnType<typeof setTimeout>;
      }
    >();
    private knockSeq = 1;
    private emoteTimers = new Map<string, ReturnType<typeof setTimeout>>();
    private objectCooldowns = new Map<string, number>();
    private objectLockTimers = new Map<string, ReturnType<typeof setTimeout>>();
    private heldItemTimers = new Map<string, ReturnType<typeof setTimeout>>();
    private petHappyUntilById = new Map<string, number>();
    private editorLock: { sessionId: string; name: string; expiresAt: number } | null = null;
    private tokenLimiter = new RateLimiter(MEDIA_TOKEN_RATE_MAX, MEDIA_TOKEN_RATE_WINDOW_MS);
    private chatLimiter = new RateLimiter(CHAT_RATE_MAX, CHAT_RATE_WINDOW_MS);
    /** Tracks which LiveKit area each session currently holds a token for, so we can evict on leave. */
    private activeMediaArea = new Map<string, string>();
    /** Local fallback chat/team store when Supabase is not configured. */
    private fallbackChat = new InMemoryDataStore(false);

    private chatStore(): DataStore {
      return store.isConfigured() ? store : this.fallbackChat;
    }

    private async isAuthorizedOwner(client: Client): Promise<boolean> {
      const caller = this.state.players.get(client.sessionId);
      const callerAuth = this.authBySession.get(client.sessionId);
      if (!caller || !callerAuth) return false;
      if (store.isConfigured()) {
        const office = await store.getOfficeById(this.officeId);
        return Boolean(office && !callerAuth.isAnonymous && office.ownerId === caller.userId);
      }
      return caller.isOwner;
    }

    private async isAuthorizedEditor(client: Client): Promise<boolean> {
      if (await this.isAuthorizedOwner(client)) return true;
      const caller = this.state.players.get(client.sessionId);
      const callerAuth = this.authBySession.get(client.sessionId);
      if (!caller || !callerAuth) return false;
      if (store.isConfigured()) {
        return !callerAuth.isAnonymous && caller.isAdmin;
      }
      return caller.isAdmin;
    }

    private buildConfigPayload(): OfficeConfigPayload {
      return {
        templateId: this.templateId,
        floorTheme: this.floorTheme,
        teams: this.teamsCache.map(toPublicTeam),
        layoutConfig: this.layoutConfig,
      };
    }

    private broadcastConfig() {
      const payload = this.buildConfigPayload();
      for (const c of this.clients) {
        c.send(MSG.officeConfig, payload);
      }
    }

    private clearExpiredEditorLock() {
      if (this.editorLock && Date.now() >= this.editorLock.expiresAt) {
        this.editorLock = null;
        this.broadcastEditorLock();
      }
    }

    private getEditorLockPayload(): EditorLockPayload {
      if (this.editorLock && Date.now() >= this.editorLock.expiresAt) {
        this.editorLock = null;
      }
      return this.editorLock
        ? {
            holderSessionId: this.editorLock.sessionId,
            holderName: this.editorLock.name,
            expiresAt: this.editorLock.expiresAt,
          }
        : { holderSessionId: null, holderName: null, expiresAt: null };
    }

    private broadcastEditorLock() {
      const payload = this.getEditorLockPayload();
      for (const c of this.clients) {
        c.send(MSG.editorLockState, payload);
      }
    }

    private currentSlots() {
      return resolveOfficeSlots(
        this.templateId,
        this.layoutConfig,
        this.teamsCache.map(toPublicTeam),
      );
    }

    private compiledFloorCache: {
      templateId: TemplateId;
      floorRef: LayoutConfig["floorData"];
      layoutRef: LayoutConfig;
      teamsRef: TeamRecord[];
      map: OfficeMap;
    } | null = null;

    private currentMap(): OfficeMap {
      const floorRef = this.layoutConfig.floorData;
      if (
        this.compiledFloorCache &&
        this.compiledFloorCache.templateId === this.templateId &&
        this.compiledFloorCache.floorRef === floorRef &&
        this.compiledFloorCache.layoutRef === this.layoutConfig &&
        this.compiledFloorCache.teamsRef === this.teamsCache
      ) {
        return this.compiledFloorCache.map;
      }
      const compiled = compileFloorData(floorRef ?? floorDataFromTemplate(this.templateId));
      const mapWithClosedWalls = applyClosedSlotWalls(compiled.map, this.currentSlots());
      this.compiledFloorCache = {
        templateId: this.templateId,
        floorRef,
        layoutRef: this.layoutConfig,
        teamsRef: this.teamsCache,
        map: mapWithClosedWalls,
      };
      return mapWithClosedWalls;
    }

    private areaInfoAt(x: number, y: number) {
      return effectiveAreaAt(this.currentMap(), this.currentSlots(), x, y);
    }

    private canSessionEnterSlot(
      sessionId: string,
      player: PlayerState,
      slot: ReturnType<typeof slotAt>,
    ): boolean {
      if (canEnterSlot(slot, { isOwner: player.isOwner, teamId: player.teamId || null })) {
        return true;
      }
      return Boolean(slot && this.admittedPasses.get(sessionId)?.has(slot.id));
    }

    private releaseSeat(sessionId: string, snapToApproach = false) {
      const player = this.state.players.get(sessionId);
      const seatId = player?.seatId;
      if (!player || !seatId) return;
      if (this.state.seats.get(seatId) === sessionId) {
        this.state.seats.delete(seatId);
      }
      player.seatId = "";
      if (player.posture === "sit" || player.posture === "type") {
        player.posture = "stand";
      }
      if (snapToApproach) {
        const map = this.currentMap();
        const seat = map.seats.find((s) => s.id === seatId);
        if (seat && (seat.approachX !== seat.x || seat.approachY !== seat.y)) {
          player.x = seat.approachX;
          player.y = seat.approachY;
          const motion = this.motion.get(sessionId);
          const client = this.clients.find((c) => c.sessionId === sessionId);
          if (motion && client) {
            motion.epoch += 1;
            motion.budget = createMoveBudget(Date.now());
            const fix: MoveCorrection = { epoch: motion.epoch, x: player.x, y: player.y };
            client.send(MSG.moveCorrect, fix);
          }
        }
      }
    }

    /** Moves any player left in a blocked tile or newly restricted team-only slot back to reception,
     *  and updates areaId if a slot changed between open/closed/focus/town_hall. */
    private relocateStrandedPlayers() {
      const slots = this.currentSlots();
      const map = this.currentMap();
      for (const client of this.clients) {
        const player = this.state.players.get(client.sessionId);
        const motion = this.motion.get(client.sessionId);
        if (!player || !motion) continue;

        const standingSlot = slotAt(slots, player.x, player.y);
        const activeSeat = player.seatId ? map.seats.find((s) => s.id === player.seatId) : null;
        const posBlocked = activeSeat
          ? isBoxBlocked(map, activeSeat.approachX, activeSeat.approachY)
          : isBoxBlocked(map, player.x, player.y);
        const invalid =
          posBlocked || !this.canSessionEnterSlot(client.sessionId, player, standingSlot);

        if (invalid) {
          this.releaseSeat(client.sessionId, false);
          const taken = [...this.state.players.entries()]
            .filter(([id]) => id !== client.sessionId)
            .map(([, p]) => ({ x: p.x, y: p.y }));
          const spot = pickSpawnNear(map, map.spawn, taken);
          const prevArea = player.areaId;
          const nextArea = effectiveAreaAt(map, slots, spot.x, spot.y).areaId;
          player.x = spot.x;
          player.y = spot.y;
          player.moving = false;
          player.areaId = nextArea;
          motion.epoch += 1;
          motion.budget = createMoveBudget(Date.now());
          const fix: MoveCorrection = { epoch: motion.epoch, x: spot.x, y: spot.y };
          client.send(MSG.moveCorrect, fix);
          if (nextArea !== prevArea) {
            this.releaseShare(client.sessionId, player.userId, prevArea, false);
            this.evictMedia(client.sessionId, player.userId, prevArea);
            void this.sendChatHistory(client, "area", nextArea);
          }
          console.log(
            `relocated stranded player office=${this.officeId} session=${client.sessionId}`,
          );
        } else {
          const prevArea = player.areaId;
          const nextArea = effectiveAreaAt(map, slots, player.x, player.y).areaId;
          if (nextArea !== prevArea) {
            player.areaId = nextArea;
            this.releaseShare(client.sessionId, player.userId, prevArea, false);
            this.evictMedia(client.sessionId, player.userId, prevArea);
            void this.sendChatHistory(client, "area", nextArea);
          }
        }
      }
    }

    private touch(sessionId: string) {
      this.lastActivity.set(sessionId, Date.now());
    }

    private async pruneDemoChat(maxAgeMs = 60 * 60 * 1000) {
      if (!this.isDemo) return;
      const cutoffIso = new Date(Date.now() - maxAgeMs).toISOString();
      const deleted = await this.chatStore().clearMessagesOlderThan(this.officeId, cutoffIso);
      if (deleted > 0) {
        console.log(`demo chat pruned office=${this.officeId} count=${deleted}`);
      }
    }

    private initMapObjects() {
      const map = this.currentMap();
      for (const def of map.objects) {
        if (this.state.objects.has(def.id)) continue;
        const st = new ObjectState();
        st.id = def.id;
        st.kind = def.kind;
        st.toggled = def.kind === "lamp";
        st.x = def.x;
        st.y = def.y;
        st.mood = "walk";
        st.note =
          def.kind === "whiteboard" ? `${def.label}\n\n• Add shared notes for the team.` : "";
        this.state.objects.set(def.id, st);
      }
    }

    private releaseObjectLocksFor(sessionId: string) {
      for (const [id, st] of this.state.objects.entries()) {
        if (st.lockedBy === sessionId) {
          st.lockedBy = "";
          st.lockedByName = "";
          const timer = this.objectLockTimers.get(id);
          if (timer) {
            clearTimeout(timer);
            this.objectLockTimers.delete(id);
          }
        }
      }
    }

    override onCreate(options?: OfficeRoomCreateOptions) {
      if (options?.roomId) this.roomId = options.roomId;
      this.officeId = options?.officeId ?? this.roomId;
      this.ownerId = options?.ownerId ?? null;
      this.isDemo = Boolean(options?.isDemo);
      if (options?.templateId) this.templateId = options.templateId;
      if (options?.floorTheme) this.floorTheme = options.floorTheme;
      if (options?.layoutConfig) this.layoutConfig = parseLayoutConfig(options.layoutConfig);
      else this.layoutConfig = { ...EMPTY_LAYOUT_CONFIG, slots: {} };
      if (typeof options?.maxPeople === "number") {
        this.maxClients = Math.max(1, Math.min(MAX_PEOPLE_HARD_CAP, options.maxPeople));
      }
      this.initMapObjects();

      // Gentle server-driven Office Pets AI (each pet wanders near its home tile, occasionally naps/idles)
      this.clock.setInterval(() => {
        const map = this.currentMap();
        const dirs = [
          [32, 0],
          [-32, 0],
          [0, 32],
          [0, -32],
          [32, 32],
          [-32, 32],
          [32, -32],
          [-32, -32],
        ] as const;
        const now = Date.now();
        for (const home of map.objects) {
          if (home.kind !== "pet") continue;
          const pet = this.state.objects.get(home.id);
          if (!pet) continue;
          if (now < (this.petHappyUntilById.get(home.id) ?? 0)) continue;
          const roll = Math.random();
          if (roll < 0.24) {
            pet.mood = "sleep";
            continue;
          }
          if (roll < 0.44) {
            pet.mood = "idle";
            continue;
          }
          pet.mood = "walk";
          const isBird = home.id.includes("pip") || home.id.includes("bird");
          const isJumper =
            home.id.includes("pebble") ||
            home.id.includes("frog") ||
            home.id.includes("clover") ||
            home.id.includes("bunny");
          const maxRange = isBird ? 175 : 135;
          const stepScale = isBird || (isJumper && Math.random() < 0.45) ? 2 : 1;
          for (let tries = 0; tries < 6; tries++) {
            const [dx, dy] = dirs[Math.floor(Math.random() * dirs.length)]!;
            const nx = pet.x + dx * stepScale;
            const ny = pet.y + dy * stepScale;
            if (Math.hypot(nx - home.x, ny - home.y) <= maxRange && !isBoxBlocked(map, nx, ny)) {
              pet.x = nx;
              pet.y = ny;
              break;
            }
          }
        }
      }, 2800);
      if (this.isDemo) {
        void this.pruneDemoChat();
        this.clock.setInterval(
          () => {
            void this.pruneDemoChat();
          },
          15 * 60 * 1000,
        );
      }
      if (store.isConfigured()) {
        void store
          .listTeams(this.officeId)
          .then((list) => {
            this.teamsCache = list;
          })
          .catch(() => {});
      }
      this.patchRate = 50;
      this.maxMessagesPerSecond = 40;

      this.onMessage(MSG.ownerTeamCreate, async (client, raw: unknown) => {
        const parsed = ownerTeamCreateSchema.safeParse(raw);
        if (!parsed.success) return;
        if (!(await this.isAuthorizedOwner(client))) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only the office owner can manage teams.",
          };
          client.send(MSG.error, err);
          return;
        }
        this.touch(client.sessionId);
        try {
          const created = await this.chatStore().createTeam({
            officeId: this.officeId,
            name: parsed.data.name,
            color: parsed.data.color,
            isClosed: parsed.data.isClosed,
            accessMode: parsed.data.accessMode,
          });
          this.teamsCache = await this.chatStore().listTeams(this.officeId);
          if (parsed.data.slotId) {
            const tpl = TEMPLATE_DEFINITIONS[this.templateId];
            const slotDef = tpl.slots.find((s) => s.id === parsed.data.slotId && s.editable);
            if (slotDef) {
              const prev = this.layoutConfig.slots[slotDef.id];
              this.layoutConfig = {
                slots: {
                  ...this.layoutConfig.slots,
                  [slotDef.id]: {
                    ...prev,
                    slotId: slotDef.id,
                    teamId: created.id,
                    name: created.name,
                    color: created.color,
                    isClosed: created.isClosed,
                    accessMode: created.accessMode,
                  },
                },
              };
              await this.chatStore().updateOfficeLayout(this.officeId, this.layoutConfig);
            }
          }
          this.broadcastConfig();
          this.relocateStrandedPlayers();
        } catch {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Could not create team. Please try again.",
          };
          client.send(MSG.error, err);
        }
      });

      this.onMessage(MSG.ownerTeamUpdate, async (client, raw: unknown) => {
        const parsed = ownerTeamUpdateSchema.safeParse(raw);
        if (!parsed.success) return;
        if (!(await this.isAuthorizedOwner(client))) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only the office owner can manage teams.",
          };
          client.send(MSG.error, err);
          return;
        }
        this.touch(client.sessionId);
        const updated = await this.chatStore().updateTeam(this.officeId, parsed.data.teamId, {
          name: parsed.data.name,
          color: parsed.data.color,
          isClosed: parsed.data.isClosed,
          accessMode: parsed.data.accessMode,
        });
        if (!updated) return;
        this.teamsCache = await this.chatStore().listTeams(this.officeId);

        const nextSlots = { ...this.layoutConfig.slots };
        let layoutChanged = false;
        if (parsed.data.slotId !== undefined) {
          // Detach team from any previous slot
          for (const [sid, ov] of Object.entries(nextSlots)) {
            if (ov.teamId === updated.id && sid !== parsed.data.slotId) {
              nextSlots[sid] = { ...ov, teamId: null };
              layoutChanged = true;
            }
          }
          if (parsed.data.slotId) {
            const tpl = TEMPLATE_DEFINITIONS[this.templateId];
            const slotDef = tpl.slots.find((s) => s.id === parsed.data.slotId && s.editable);
            if (slotDef) {
              nextSlots[slotDef.id] = {
                ...nextSlots[slotDef.id],
                slotId: slotDef.id,
                teamId: updated.id,
                name: updated.name,
                color: updated.color,
                isClosed: updated.isClosed,
                accessMode: updated.accessMode,
              };
              layoutChanged = true;
            }
          }
        } else {
          // Sync updated team name/color/access into any slot currently linked to it
          for (const [sid, ov] of Object.entries(nextSlots)) {
            if (ov.teamId === updated.id) {
              nextSlots[sid] = {
                ...ov,
                name: updated.name,
                color: updated.color,
                isClosed: updated.isClosed,
                accessMode: updated.accessMode,
              };
              layoutChanged = true;
            }
          }
        }
        if (layoutChanged) {
          this.layoutConfig = { slots: nextSlots };
          await this.chatStore().updateOfficeLayout(this.officeId, this.layoutConfig);
        }
        this.broadcastConfig();
        this.relocateStrandedPlayers();
      });

      this.onMessage(MSG.ownerTeamDelete, async (client, raw: unknown) => {
        const parsed = ownerTeamDeleteSchema.safeParse(raw);
        if (!parsed.success) return;
        if (!(await this.isAuthorizedOwner(client))) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only the office owner can manage teams.",
          };
          client.send(MSG.error, err);
          return;
        }
        this.touch(client.sessionId);
        const ok = await this.chatStore().deleteTeam(this.officeId, parsed.data.teamId);
        if (!ok) return;
        this.teamsCache = await this.chatStore().listTeams(this.officeId);

        // Clear deleted team from any live players and slot overrides
        for (const [sid, p] of this.state.players.entries()) {
          if (p.teamId === parsed.data.teamId) {
            p.teamId = "";
            const auth = this.authBySession.get(sid);
            if (auth) auth.teamId = null;
          }
        }
        const nextSlots = { ...this.layoutConfig.slots };
        let layoutChanged = false;
        for (const [slotId, ov] of Object.entries(nextSlots)) {
          if (ov.teamId === parsed.data.teamId) {
            nextSlots[slotId] = { ...ov, teamId: null };
            layoutChanged = true;
          }
        }
        if (layoutChanged) {
          this.layoutConfig = { slots: nextSlots };
          await this.chatStore().updateOfficeLayout(this.officeId, this.layoutConfig);
        }
        this.broadcastConfig();
        this.relocateStrandedPlayers();
      });

      this.onMessage(MSG.ownerSlotUpdate, async (client, raw: unknown) => {
        const parsed = ownerSlotUpdateSchema.safeParse(raw);
        if (!parsed.success) return;
        if (!(await this.isAuthorizedOwner(client))) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only the office owner can update spaces.",
          };
          client.send(MSG.error, err);
          return;
        }
        this.touch(client.sessionId);
        const tpl = TEMPLATE_DEFINITIONS[this.templateId];
        const slotDef = tpl.slots.find((s) => s.id === parsed.data.slotId && s.editable);
        if (!slotDef) return;

        const prev = this.layoutConfig.slots[slotDef.id];
        this.layoutConfig = {
          slots: {
            ...this.layoutConfig.slots,
            [slotDef.id]: {
              ...prev,
              ...parsed.data,
              slotId: slotDef.id,
            },
          },
        };
        await this.chatStore().updateOfficeLayout(this.officeId, this.layoutConfig);
        this.broadcastConfig();
        this.relocateStrandedPlayers();
      });

      this.onMessage(MSG.ownerAssignTeam, async (client, raw: unknown) => {
        const parsed = ownerAssignTeamSchema.safeParse(raw);
        if (!parsed.success) return;
        if (!(await this.isAuthorizedOwner(client))) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only the office owner can assign teams.",
          };
          client.send(MSG.error, err);
          return;
        }
        this.touch(client.sessionId);
        const targetPlayer = this.state.players.get(parsed.data.sessionId);
        const targetAuth = this.authBySession.get(parsed.data.sessionId);
        if (!targetPlayer || !targetAuth) return;

        if (parsed.data.teamId !== null) {
          const exists = this.teamsCache.some((t) => t.id === parsed.data.teamId);
          if (!exists && store.isConfigured()) return;
        }
        targetPlayer.teamId = parsed.data.teamId ?? "";
        targetAuth.teamId = parsed.data.teamId;
        if (store.isConfigured()) {
          await store.upsertMember({
            officeId: this.officeId,
            userId: targetPlayer.userId,
            displayName: targetPlayer.name,
            avatarId: targetPlayer.avatarId,
            teamId: parsed.data.teamId,
            role: targetAuth.isOwner ? "owner" : "member",
          });
        }
        const targetClient = this.clients.find((c) => c.sessionId === parsed.data.sessionId);
        if (targetClient) {
          const reply: ProfileUpdatedPayload = {
            name: targetPlayer.name,
            avatarId: targetPlayer.avatarId,
            teamId: parsed.data.teamId,
          };
          targetClient.send(MSG.profileUpdated, reply);
        }
        this.relocateStrandedPlayers();
      });

      this.onMessage(MSG.ownerEntrySet, async (client, raw: unknown) => {
        const parsed = ownerEntrySetSchema.safeParse(raw);
        if (!parsed.success) return;
        if (!(await this.isAuthorizedOwner(client))) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only the office owner can set the office entry.",
          };
          client.send(MSG.error, err);
          return;
        }
        const map = this.currentMap();
        if (isBoxBlocked(map, parsed.data.x, parsed.data.y)) return;
        this.touch(client.sessionId);
        this.layoutConfig = {
          ...this.layoutConfig,
          entryPoint: { x: Math.round(parsed.data.x), y: Math.round(parsed.data.y) },
        };
        await this.chatStore().updateOfficeLayout(this.officeId, this.layoutConfig);
        this.broadcastConfig();
      });

      this.onMessage(MSG.editorLockAcquire, async (client) => {
        if (!(await this.isAuthorizedEditor(client))) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only the office owner and admins can edit the floor.",
          };
          client.send(MSG.error, err);
          return;
        }
        this.clearExpiredEditorLock();
        const player = this.state.players.get(client.sessionId);
        if (!player) return;
        if (this.editorLock && this.editorLock.sessionId !== client.sessionId) {
          client.send(MSG.editorLockState, this.getEditorLockPayload());
          return;
        }
        this.editorLock = {
          sessionId: client.sessionId,
          name: player.name,
          expiresAt: Date.now() + 5 * 60_000,
        };
        this.broadcastEditorLock();
      });

      this.onMessage(MSG.editorLockRelease, (client) => {
        if (this.editorLock && this.editorLock.sessionId === client.sessionId) {
          this.editorLock = null;
          this.broadcastEditorLock();
        }
      });

      this.onMessage(MSG.floorPublish, async (client, raw: unknown) => {
        if (!(await this.isAuthorizedEditor(client))) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only the office owner and admins can edit the floor.",
          };
          client.send(MSG.error, err);
          const reply: FloorPublishedPayload = { ok: false, error: err.message };
          client.send(MSG.floorPublished, reply);
          return;
        }
        this.clearExpiredEditorLock();
        if (this.editorLock && this.editorLock.sessionId !== client.sessionId) {
          const reply: FloorPublishedPayload = {
            ok: false,
            error: `${this.editorLock.name} is currently editing the floor.`,
          };
          client.send(MSG.floorPublished, reply);
          return;
        }
        const parsed = floorPublishSchema.safeParse(raw);
        if (!parsed.success) {
          const reply: FloorPublishedPayload = { ok: false, error: "Invalid floor layout data." };
          client.send(MSG.floorPublished, reply);
          return;
        }
        const nextFloorData = {
          ...parsed.data.floorData,
          templateId: this.templateId,
        };
        const check = validateFloorDraft(nextFloorData);
        if (!check.ok) {
          const reply: FloorPublishedPayload = { ok: false, error: check.error };
          client.send(MSG.floorPublished, reply);
          return;
        }

        this.touch(client.sessionId);
        const callerName = this.state.players.get(client.sessionId)?.name ?? "Owner";
        const prevVersions = this.layoutConfig.floorVersions ?? [];
        const newVersion = {
          id: `v_${Date.now().toString(36)}`,
          savedAt: new Date().toISOString(),
          savedBy: callerName,
          floorData: nextFloorData,
        };
        const nextVersions = [newVersion, ...prevVersions].slice(0, 10);

        this.layoutConfig = {
          ...this.layoutConfig,
          floorData: nextFloorData,
          floorVersions: nextVersions,
        };
        if (this.editorLock && this.editorLock.sessionId === client.sessionId) {
          this.editorLock.expiresAt = Date.now() + 5 * 60_000;
        }
        this.compiledFloorCache = null;
        await this.chatStore().updateOfficeLayout(this.officeId, this.layoutConfig);

        // Release any occupied seats that were removed or moved
        const nextMap = this.currentMap();
        const validSeatIds = new Set(nextMap.seats.map((s) => s.id));
        for (const [seatId, occupantSid] of [...this.state.seats.entries()]) {
          if (!validSeatIds.has(seatId)) {
            this.releaseSeat(String(occupantSid), false);
            this.state.seats.delete(seatId);
          }
        }

        // Sync interactive objects with new compiled map
        const nextObjIds = new Set(nextMap.objects.map((o) => o.id));
        for (const objId of [...this.state.objects.keys()]) {
          if (!nextObjIds.has(objId)) {
            this.state.objects.delete(objId);
          }
        }
        for (const def of nextMap.objects) {
          if (!this.state.objects.has(def.id)) {
            const os = new ObjectState();
            os.id = def.id;
            os.kind = def.kind;
            os.x = def.x;
            os.y = def.y;
            os.toggled = def.kind === "lamp";
            os.mood = def.kind === "pet" ? "walk" : "";
            this.state.objects.set(def.id, os);
          }
        }

        this.broadcastConfig();
        this.relocateStrandedPlayers();
        const reply: FloorPublishedPayload = { ok: true };
        client.send(MSG.floorPublished, reply);
        console.log(
          `floor published office=${this.officeId} objects=${nextFloorData.placedObjects.length} patches=${nextFloorData.tilePatches.length}`,
        );
      });

      this.onMessage(MSG.ownerSpeakerSet, async (client, raw: unknown) => {
        const parsed = ownerSpeakerSetSchema.safeParse(raw);
        if (!parsed.success) return;
        if (!(await this.isAuthorizedOwner(client))) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only the office owner can designate Town Hall speakers.",
          };
          client.send(MSG.error, err);
          return;
        }
        this.touch(client.sessionId);
        const target = this.state.players.get(parsed.data.sessionId);
        if (!target) return;

        target.isSpeaker = parsed.data.isSpeaker;
        const info = this.areaInfoAt(target.x, target.y);
        if (info.spaceType === "town_hall") {
          const canPublish = target.isOwner || target.isSpeaker;
          if (!canPublish) {
            this.releaseShare(parsed.data.sessionId, target.userId, info.areaId, false);
          }
          if (media.isConfigured() && media.setPublishPermissions) {
            await media.setPublishPermissions({
              officeId: this.roomId,
              areaId: info.areaId,
              identity: target.userId,
              canPublish,
              allowScreenShare:
                canPublish &&
                String(this.state.shares.get(info.areaId) ?? "") === parsed.data.sessionId,
            });
          }
        }
        console.log(
          `speaker updated office=${this.officeId} target=${parsed.data.sessionId} speaker=${parsed.data.isSpeaker}`,
        );
      });

      this.onMessage(MSG.profileUpdate, async (client, raw: unknown) => {
        const parsed = profileUpdateSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        const auth = this.authBySession.get(client.sessionId);
        if (!player || !auth) return;
        this.touch(client.sessionId);

        let nextTeamId: string | null = player.teamId || null;
        if (parsed.data.teamId !== undefined) {
          if (parsed.data.teamId === null) {
            nextTeamId = null;
          } else if (store.isConfigured()) {
            const teams = await store.listTeams(this.officeId);
            const target = teams.find((t) => t.id === parsed.data.teamId);
            if (!target) {
              const err: ServerErrorPayload = {
                code: "team_forbidden",
                scope: "room",
                message: "That team does not exist.",
              };
              client.send(MSG.error, err);
              return;
            }
            const existingMember = await store.getMember(this.officeId, player.userId);
            if (
              !canJoinTeam(target, {
                isOwner: auth.isOwner,
                currentMemberTeamId: existingMember?.teamId ?? auth.teamId,
                suppliedToken: parsed.data.teamInviteToken,
              })
            ) {
              const err: ServerErrorPayload = {
                code: "team_forbidden",
                scope: "room",
                message:
                  "This team is invite-only. Ask the owner to assign you or share the team invite token.",
              };
              client.send(MSG.error, err);
              console.log(`team switch denied office=${this.officeId} session=${client.sessionId}`);
              return;
            }
            nextTeamId = target.id;
          } else {
            nextTeamId = parsed.data.teamId;
          }
        }

        const nextName = parsed.data.name ?? player.name;
        const nextAvatar = parsed.data.avatarId ?? player.avatarId;
        player.name = nextName;
        player.avatarId = nextAvatar;
        player.teamId = nextTeamId ?? "";
        auth.name = nextName;
        auth.avatarId = nextAvatar;
        auth.teamId = nextTeamId;

        if (store.isConfigured()) {
          await store.upsertMember({
            officeId: this.officeId,
            userId: player.userId,
            displayName: nextName,
            avatarId: nextAvatar,
            teamId: nextTeamId,
            role: auth.isOwner ? "owner" : "member",
          });
        }

        const reply: ProfileUpdatedPayload = {
          name: nextName,
          avatarId: nextAvatar,
          teamId: nextTeamId,
        };
        client.send(MSG.profileUpdated, reply);
      });

      // Disconnect clients after idleTimeoutMs with no movement, chat, status, or input activity.
      this.clock.setInterval(() => {
        const now = Date.now();
        for (const client of [...this.clients]) {
          const last = this.lastActivity.get(client.sessionId);
          if (last === undefined || now - last < idleTimeoutMs) continue;
          const player = this.state.players.get(client.sessionId);
          this.forcedDisconnects.add(client.sessionId);
          this.releaseSeat(client.sessionId, false);
          if (player) {
            this.releaseShare(client.sessionId, player.userId, player.areaId, true);
            this.evictMedia(client.sessionId, player.userId, player.areaId);
          }
          const payload: IdlePayload = {
            reason: "You were disconnected after 10 minutes of inactivity.",
          };
          client.send(MSG.idle, payload);
          client.leave(4004);
          console.log(`idle disconnect office=${this.officeId} session=${client.sessionId}`);
        }
      }, idleCheckMs);

      this.onMessage(MSG.activity, (client, raw: unknown) => {
        const parsed = emptyMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        if (!this.state.players.has(client.sessionId)) return;
        this.touch(client.sessionId);
      });

      this.onMessage(MSG.knockRequest, (client, raw: unknown) => {
        const parsed = knockRequestSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;
        this.touch(client.sessionId);

        const slots = this.currentSlots();
        const slot = slots.find((s) => s.id === parsed.data.slotId);
        if (!slot || !slot.isClosed) return;

        // If already allowed, let them right in.
        if (this.canSessionEnterSlot(client.sessionId, player, slot)) {
          const reply: KnockResultPayload = {
            slotId: slot.id,
            slotName: slot.name,
            status: "admitted",
            message: `You already have access to ${slot.name}.`,
          };
          client.send(MSG.knockResult, reply);
          return;
        }

        const insiders: Client[] = [];
        const authorizedInsiders: Client[] = [];
        for (const c of this.clients) {
          if (c.sessionId === client.sessionId) continue;
          const p = this.state.players.get(c.sessionId);
          if (!p) continue;
          if (slotAt(slots, p.x, p.y)?.id !== slot.id) continue;
          insiders.push(c);
          if (
            slot.accessMode === "everyone" ||
            p.isOwner ||
            (slot.teamId && p.teamId === slot.teamId)
          ) {
            authorizedInsiders.push(c);
          }
        }

        if (insiders.length === 0) {
          const reply: KnockResultPayload = {
            slotId: slot.id,
            slotName: slot.name,
            status: "empty",
            message: `No one is inside ${slot.name} to answer.`,
          };
          client.send(MSG.knockResult, reply);
          return;
        }

        if (authorizedInsiders.length === 0) {
          const reply: KnockResultPayload = {
            slotId: slot.id,
            slotName: slot.name,
            status: "not_allowed",
            message: `${slot.name} is members-only.`,
          };
          client.send(MSG.knockResult, reply);
          return;
        }

        const knockId = `k_${this.knockSeq++}`;
        const timer = setTimeout(() => {
          const cur = this.pendingKnocks.get(knockId);
          if (!cur) return;
          this.pendingKnocks.delete(knockId);
          const knocker = this.clients.find((c) => c.sessionId === cur.knockerSessionId);
          if (knocker) {
            const timeoutReply: KnockResultPayload = {
              knockId,
              slotId: cur.slotId,
              slotName: cur.slotName,
              status: "timeout",
              message: `No one answered in ${cur.slotName}.`,
            };
            knocker.send(MSG.knockResult, timeoutReply);
          }
        }, 15_000);

        this.pendingKnocks.set(knockId, {
          knockId,
          slotId: slot.id,
          slotName: slot.name,
          knockerSessionId: client.sessionId,
          timer,
        });

        const pendingReply: KnockResultPayload = {
          knockId,
          slotId: slot.id,
          slotName: slot.name,
          status: "pending",
          message: `Knocking on ${slot.name}…`,
        };
        client.send(MSG.knockResult, pendingReply);

        const incoming: KnockIncomingPayload = {
          knockId,
          slotId: slot.id,
          slotName: slot.name,
          fromSessionId: client.sessionId,
          fromName: player.name,
        };
        for (const insider of authorizedInsiders) {
          insider.send(MSG.knockIncoming, incoming);
        }
      });

      this.onMessage(MSG.knockRespond, (client, raw: unknown) => {
        const parsed = knockRespondSchema.safeParse(raw);
        if (!parsed.success) return;
        const responder = this.state.players.get(client.sessionId);
        if (!responder) return;
        const knock = this.pendingKnocks.get(parsed.data.knockId);
        if (!knock) return;

        const slots = this.currentSlots();
        const slot = slots.find((s) => s.id === knock.slotId);
        if (!slot) return;
        // Responder must be inside the room and authorized to admit.
        if (
          slotAt(slots, responder.x, responder.y)?.id !== slot.id ||
          (slot.accessMode === "team_only" &&
            !responder.isOwner &&
            (!slot.teamId || responder.teamId !== slot.teamId))
        ) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only an authorized person inside the room can answer a knock.",
          };
          client.send(MSG.error, err);
          return;
        }

        clearTimeout(knock.timer);
        this.pendingKnocks.delete(knock.knockId);

        const knocker = this.clients.find((c) => c.sessionId === knock.knockerSessionId);
        if (parsed.data.admit) {
          const passes = this.admittedPasses.get(knock.knockerSessionId) ?? new Set<string>();
          passes.add(knock.slotId);
          this.admittedPasses.set(knock.knockerSessionId, passes);
          if (knocker) {
            const reply: KnockResultPayload = {
              knockId: knock.knockId,
              slotId: knock.slotId,
              slotName: knock.slotName,
              status: "admitted",
              message: `${responder.name} let you into ${knock.slotName}.`,
            };
            knocker.send(MSG.knockResult, reply);
          }
        } else if (knocker) {
          const reply: KnockResultPayload = {
            knockId: knock.knockId,
            slotId: knock.slotId,
            slotName: knock.slotName,
            status: "declined",
            message: `Your request to enter ${knock.slotName} was declined.`,
          };
          knocker.send(MSG.knockResult, reply);
        }
      });

      this.onMessage(MSG.move, (client, raw: unknown) => {
        const player = this.state.players.get(client.sessionId);
        const motion = this.motion.get(client.sessionId);
        if (!player || !motion) return;

        const parsed = moveMessageSchema.safeParse(raw);
        if (!parsed.success) return; // malformed: ignore
        const msg = parsed.data;
        if (msg.epoch !== motion.epoch) return; // stale, sent before our last correction
        this.touch(client.sessionId);

        const map = this.currentMap();
        // If standing up from a seat (including a blocking sofa tile), release the seat first
        // and validate movement from the seat's open approach tile.
        let origin = { x: player.x, y: player.y };
        if (player.seatId && msg.moving) {
          const prevSeat = map.seats.find((s) => s.id === player.seatId);
          this.releaseSeat(client.sessionId, false);
          if (prevSeat) origin = { x: prevSeat.approachX, y: prevSeat.approachY };
        }
        const result = validateMove(map, motion.budget, origin, { x: msg.x, y: msg.y }, Date.now());
        if (!result.ok) {
          motion.epoch += 1;
          const fix: MoveCorrection = { epoch: motion.epoch, x: player.x, y: player.y };
          client.send(MSG.moveCorrect, fix);
          console.log(`move rejected session=${client.sessionId} reason=${result.reason}`);
          return;
        }
        const slots = this.currentSlots();
        const destSlot = slotAt(slots, msg.x, msg.y);
        if (!this.canSessionEnterSlot(client.sessionId, player, destSlot)) {
          motion.epoch += 1;
          const fix: MoveCorrection = { epoch: motion.epoch, x: player.x, y: player.y };
          client.send(MSG.moveCorrect, fix);
          console.log(`move rejected session=${client.sessionId} reason=restricted`);
          return;
        }
        const prevArea = player.areaId;
        const nextArea = effectiveAreaAt(map, slots, msg.x, msg.y).areaId;
        player.x = msg.x;
        player.y = msg.y;
        player.direction = msg.direction;
        player.moving = msg.moving;
        if (msg.moving && player.posture !== "stand") {
          player.posture = "stand";
        }
        player.areaId = nextArea;

        if (nextArea !== prevArea) {
          this.releaseShare(client.sessionId, player.userId, prevArea, false);
          this.evictMedia(client.sessionId, player.userId, prevArea);
          void this.sendChatHistory(client, "area", nextArea);
        }
      });

      this.onMessage(MSG.status, (client, raw: unknown) => {
        const parsed = statusMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;
        this.touch(client.sessionId);
        player.status = parsed.data.status;
      });

      this.onMessage(MSG.posture, (client, raw: unknown) => {
        const parsed = postureMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;
        this.touch(client.sessionId);
        player.posture = parsed.data.posture;
        if (parsed.data.direction) player.direction = parsed.data.direction;
        if (parsed.data.posture !== "stand") player.moving = false;
      });

      this.onMessage(MSG.seatClaim, (client, raw: unknown) => {
        const parsed = seatClaimSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        const motion = this.motion.get(client.sessionId);
        if (!player || !motion) return;
        this.touch(client.sessionId);

        const map = this.currentMap();
        const seat = map.seats.find((s) => s.id === parsed.data.seatId);
        if (!seat) {
          const denied: SeatDeniedPayload = { seatId: parsed.data.seatId, reason: "not_found" };
          client.send(MSG.seatDenied, denied);
          return;
        }

        const slots = this.currentSlots();
        const destSlot = slotAt(slots, seat.x, seat.y);
        if (!this.canSessionEnterSlot(client.sessionId, player, destSlot)) {
          const denied: SeatDeniedPayload = { seatId: seat.id, reason: "restricted" };
          client.send(MSG.seatDenied, denied);
          return;
        }

        const distApproach = Math.hypot(player.x - seat.approachX, player.y - seat.approachY);
        const distCenter = Math.hypot(player.x - seat.x, player.y - seat.y);
        if (Math.min(distApproach, distCenter) > 84) {
          const denied: SeatDeniedPayload = { seatId: seat.id, reason: "too_far" };
          client.send(MSG.seatDenied, denied);
          return;
        }

        // Atomic single-occupant seat claim
        const currentOccupant = this.state.seats.get(seat.id);
        if (currentOccupant && currentOccupant !== client.sessionId) {
          const occupantName = this.state.players.get(currentOccupant)?.name;
          const denied: SeatDeniedPayload = {
            seatId: seat.id,
            reason: "taken",
            ...(occupantName ? { occupantName } : {}),
          };
          client.send(MSG.seatDenied, denied);
          return;
        }

        // Release any previous seat held by this player
        if (player.seatId && player.seatId !== seat.id) {
          this.releaseSeat(client.sessionId, false);
        }

        const prevArea = player.areaId;
        const nextArea = effectiveAreaAt(map, slots, seat.x, seat.y).areaId;
        this.state.seats.set(seat.id, client.sessionId);
        player.seatId = seat.id;
        player.x = seat.x;
        player.y = seat.y;
        player.direction = seat.facing;
        player.moving = false;
        player.posture = seat.kind === "desk" ? "type" : "sit";
        player.areaId = nextArea;
        motion.epoch += 1;
        motion.budget = createMoveBudget(Date.now());
        const fix: MoveCorrection = { epoch: motion.epoch, x: seat.x, y: seat.y };
        client.send(MSG.moveCorrect, fix);

        if (nextArea !== prevArea) {
          this.releaseShare(client.sessionId, player.userId, prevArea, false);
          this.evictMedia(client.sessionId, player.userId, prevArea);
          void this.sendChatHistory(client, "area", nextArea);
        }
      });

      this.onMessage(MSG.seatLeave, (client) => {
        if (!this.state.players.has(client.sessionId)) return;
        this.touch(client.sessionId);
        this.releaseSeat(client.sessionId, true);
      });

      this.onMessage(MSG.objectInteract, (client, raw: unknown) => {
        const parsed = objectInteractSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;
        this.touch(client.sessionId);

        const { objectId, action, payload } = parsed.data;
        const map = this.currentMap();
        const def = map.objects.find((o) => o.id === objectId);
        const st = this.state.objects.get(objectId);
        if (!def || !st) {
          const denied: ObjectDeniedPayload = { objectId, reason: "not_found" };
          client.send(MSG.objectDenied, denied);
          return;
        }
        const spec = OBJECT_SPECS[def.kind];

        if (action !== "update_note") {
          const dLive = Math.hypot(player.x - st.x, player.y - st.y);
          const dApproach = Math.hypot(player.x - def.approachX, player.y - def.approachY);
          if (Math.min(dLive, dApproach) > spec.maxDistancePx) {
            const denied: ObjectDeniedPayload = { objectId, reason: "too_far" };
            client.send(MSG.objectDenied, denied);
            return;
          }
        }

        // Atomic single-user lock check
        if (spec.singleUser && st.lockedBy && st.lockedBy !== client.sessionId) {
          const denied: ObjectDeniedPayload = {
            objectId,
            reason: "busy",
            holderName: st.lockedByName || undefined,
          };
          client.send(MSG.objectDenied, denied);
          return;
        }

        // Cooldown check
        const now = Date.now();
        if (spec.cooldownMs > 0 && action !== "update_note") {
          const nextAllowed = this.objectCooldowns.get(objectId) ?? 0;
          if (now < nextAllowed) {
            const denied: ObjectDeniedPayload = { objectId, reason: "cooldown" };
            client.send(MSG.objectDenied, denied);
            return;
          }
          this.objectCooldowns.set(objectId, now + spec.cooldownMs);
        }

        // Acquire exclusive lock if singleUser
        if (spec.singleUser && spec.lockDurationMs > 0) {
          st.lockedBy = client.sessionId;
          st.lockedByName = player.name;
          const prevT = this.objectLockTimers.get(objectId);
          if (prevT) clearTimeout(prevT);
          this.objectLockTimers.set(
            objectId,
            setTimeout(() => {
              const cur = this.state.objects.get(objectId);
              if (cur && cur.lockedBy === client.sessionId) {
                cur.lockedBy = "";
                cur.lockedByName = "";
              }
              this.objectLockTimers.delete(objectId);
            }, spec.lockDurationMs),
          );
        }

        const scheduleHeldClear = (item: string, durationMs: number) => {
          const prevHold = this.heldItemTimers.get(client.sessionId);
          if (prevHold) clearTimeout(prevHold);
          this.heldItemTimers.set(
            client.sessionId,
            setTimeout(() => {
              const p = this.state.players.get(client.sessionId);
              if (p && p.heldItem === item) {
                p.heldItem = "";
                if (item === "coffee" && p.posture === "coffee") {
                  p.posture = "standing";
                }
              }
              this.heldItemTimers.delete(client.sessionId);
            }, durationMs),
          );
        };

        if (def.kind === "coffee_machine" && action === "brew") {
          player.heldItem = "coffee";
          player.posture = "coffee";
          st.seq += 1;
          scheduleHeldClear("coffee", 150_000);
        } else if (def.kind === "lamp" && action === "toggle") {
          st.toggled = !st.toggled;
          st.seq += 1;
        } else if (
          (def.kind === "whiteboard" || def.kind === "arcade") &&
          action === "update_note"
        ) {
          st.note = (payload ?? "").slice(0, 2000);
          st.seq += 1;
        } else if (def.kind === "pet" && action === "pet") {
          st.mood = "happy";
          st.seq += 1;
          this.petHappyUntilById.set(objectId, Date.now() + 4000);
        } else if (def.kind === "water_cooler" && action === "sip") {
          player.heldItem = "water";
          st.seq += 1;
          scheduleHeldClear("water", 25_000);
        } else if (def.kind === "snack_shelf" && action === "snack") {
          player.heldItem = "snack";
          st.seq += 1;
          scheduleHeldClear("snack", 35_000);
        } else if (def.kind === "speaker" && action === "toggle") {
          st.toggled = !st.toggled;
          st.seq += 1;
        } else if (def.kind === "gong" && action === "ring") {
          st.seq += 1;
        }
      });

      this.onMessage(MSG.emote, (client, raw: unknown) => {
        const parsed = emoteMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;
        this.touch(client.sessionId);

        const prevTimer = this.emoteTimers.get(client.sessionId);
        if (prevTimer) {
          clearTimeout(prevTimer);
          this.emoteTimers.delete(client.sessionId);
        }

        const next = parsed.data.emote;
        // Toggle raise_hand if already raised.
        if (next === "raise_hand" && player.emote === "raise_hand") {
          player.emote = "";
          player.emoteSeq += 1;
          return;
        }

        player.emote = next;
        player.emoteSeq += 1;

        if (next === "wave" && parsed.data.targetSessionId) {
          const target = this.clients.find((c) => c.sessionId === parsed.data.targetSessionId);
          if (target && target.sessionId !== client.sessionId) {
            const payload: WaveReceivedPayload = {
              fromSessionId: client.sessionId,
              fromName: player.name,
            };
            target.send(MSG.waveReceived, payload);
          }
        }

        if (next && next !== "raise_hand") {
          const t = setTimeout(() => {
            const p = this.state.players.get(client.sessionId);
            if (p && p.emote === next) {
              p.emote = "";
            }
            this.emoteTimers.delete(client.sessionId);
          }, 3400);
          this.emoteTimers.set(client.sessionId, t);
        }
      });

      this.onMessage(MSG.speaking, (client, raw: unknown) => {
        const parsed = speakingMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;
        player.voiceLevel = parsed.data.level;
      });

      this.onMessage(MSG.chatLoad, async (client, raw: unknown) => {
        const parsed = chatLoadSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;
        this.touch(client.sessionId);

        if (parsed.data.scope === "office") {
          await this.sendChatHistory(client, "office", "office");
          return;
        }
        if (parsed.data.scope === "area") {
          await this.sendChatHistory(client, "area", player.areaId);
          return;
        }
        if (parsed.data.scope === "channel") {
          const chId = parsed.data.channelId;
          if (!chId) return;
          if (!this.canReadChannel(player, chId)) {
            const err: ServerErrorPayload = {
              code: "forbidden",
              scope: "chat",
              message: "You don't have access to this channel.",
            };
            client.send(MSG.error, err);
            return;
          }
          const lookupArea = chId === "ch-general" ? "office" : chId;
          await this.sendChatHistory(
            client,
            lookupArea === "office" ? "office" : "channel",
            lookupArea,
          );
          return;
        }
        if (parsed.data.scope === "dm") {
          const targetUserId = parsed.data.targetUserId;
          if (!targetUserId || targetUserId === player.userId) return;
          const key = dmAreaKey(player.userId, targetUserId);
          await this.sendChatHistory(client, "dm", key);
        }
      });

      this.onMessage(MSG.chat, async (client, raw: unknown) => {
        const parsed = chatMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;
        this.touch(client.sessionId);

        if (!this.chatLimiter.allow(client.sessionId)) {
          const err: ServerErrorPayload = {
            code: "rate_limited",
            scope: "chat",
            message: "You are sending messages too fast. Please wait a moment.",
          };
          client.send(MSG.error, err);
          console.log(`chat rate-limited office=${this.officeId} session=${client.sessionId}`);
          return;
        }

        let targetArea: string;
        let dmTargetUserId: string | null = null;
        let channelId: string | null = null;

        if (parsed.data.scope === "office") {
          targetArea = "office";
        } else if (parsed.data.scope === "area") {
          targetArea = player.areaId;
        } else if (parsed.data.scope === "channel") {
          const chId = parsed.data.channelId;
          if (!chId) return;
          if (!this.canPostChannel(player, chId)) {
            const err: ServerErrorPayload = {
              code: "forbidden",
              scope: "chat",
              message:
                chId === ANNOUNCEMENTS_CHANNEL_ID
                  ? "Only the office owner and admins can post in #announcements."
                  : "You don't have permission to post in this channel.",
            };
            client.send(MSG.error, err);
            console.log(
              `chat channel denied office=${this.officeId} session=${client.sessionId} channel=${chId}`,
            );
            return;
          }
          channelId = chId;
          targetArea = chId === "ch-general" ? "office" : chId;
        } else {
          const targetUserId = parsed.data.targetUserId;
          if (!targetUserId || targetUserId === player.userId) return;
          dmTargetUserId = targetUserId;
          targetArea = dmAreaKey(player.userId, targetUserId);
        }

        let record: ChatRecord;
        try {
          record = await this.chatStore().insertMessage({
            officeId: this.officeId,
            areaId: targetArea,
            userId: player.userId,
            displayName: player.name,
            body: parsed.data.body,
          });
        } catch {
          const err: ServerErrorPayload = {
            code: "chat_failed",
            scope: "chat",
            message: "Message could not be sent. Please try again.",
          };
          client.send(MSG.error, err);
          console.log(`chat insert failed office=${this.officeId} area=${targetArea}`);
          return;
        }

        // Never log chat text — metadata only.
        for (const recipient of this.clients) {
          const rp = this.state.players.get(recipient.sessionId);
          if (!rp) continue;
          if (dmTargetUserId) {
            if (rp.userId === player.userId || rp.userId === dmTargetUserId) {
              recipient.send(MSG.chatNew, record);
            }
          } else if (channelId) {
            if (this.canReadChannel(rp, channelId)) {
              recipient.send(MSG.chatNew, record);
            }
          } else if (targetArea === "office" || rp.areaId === targetArea) {
            recipient.send(MSG.chatNew, record);
          }
        }
      });

      this.onMessage(MSG.ownerRemove, async (client, raw: unknown) => {
        const parsed = ownerRemoveSchema.safeParse(raw);
        if (!parsed.success) return;
        const caller = this.state.players.get(client.sessionId);
        const callerAuth = this.authBySession.get(client.sessionId);
        if (!caller || !callerAuth) return;

        // Re-check ownership on every owner action.
        let authorized = false;
        if (store.isConfigured()) {
          const office = await store.getOfficeById(this.officeId);
          authorized = Boolean(
            office && !callerAuth.isAnonymous && office.ownerId === caller.userId,
          );
        } else {
          authorized = caller.isOwner;
        }
        if (!authorized) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "room",
            message: "Only the office owner can remove people.",
          };
          client.send(MSG.error, err);
          console.log(`owner remove denied office=${this.officeId} session=${client.sessionId}`);
          return;
        }

        const targetSessionId = parsed.data.sessionId;
        if (targetSessionId === client.sessionId) return;
        const targetPlayer = this.state.players.get(targetSessionId);
        if (!targetPlayer) return;

        if (store.isConfigured()) {
          try {
            await store.blockUser(this.officeId, targetPlayer.userId);
          } catch {
            console.log(`block user failed office=${this.officeId}`);
          }
        }
        this.releaseShare(targetSessionId, targetPlayer.userId, targetPlayer.areaId, true);
        this.evictMedia(targetSessionId, targetPlayer.userId, targetPlayer.areaId);

        const targetClient = this.clients.find((c) => c.sessionId === targetSessionId);
        if (targetClient) {
          this.forcedDisconnects.add(targetSessionId);
          const payload: RemovedPayload = { reason: "Removed by the office owner." };
          targetClient.send(MSG.removed, payload);
          targetClient.leave(4003);
        }
        console.log(`owner removed office=${this.officeId} target=${targetSessionId}`);
      });

      this.onMessage(MSG.shareRequest, async (client, raw: unknown) => {
        const parsed = emptyMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        const player = this.state.players.get(client.sessionId);
        if (!player) return;

        const areaId = player.areaId;
        const areaInfo = this.areaInfoAt(player.x, player.y);
        if (areaInfo.spaceType === "focus") {
          const denied: ShareDeniedPayload = { areaId, reason: "focus_zone" };
          client.send(MSG.shareDenied, denied);
          return;
        }
        if (areaInfo.spaceType === "town_hall" && !player.isOwner && !player.isSpeaker) {
          const denied: ShareDeniedPayload = { areaId, reason: "not_speaker" };
          client.send(MSG.shareDenied, denied);
          console.log(
            `share denied office=${this.roomId} area=${areaId} session=${client.sessionId} reason=not_speaker`,
          );
          return;
        }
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
        const areaInfo = this.areaInfoAt(player.x, player.y);
        const prevMediaArea = this.activeMediaArea.get(client.sessionId);
        if (prevMediaArea && prevMediaArea !== requestedArea) {
          this.evictMedia(client.sessionId, identity, prevMediaArea);
        }

        // Focus Zones have no proximity audio/video — refuse media tokens server-side.
        if (areaInfo.spaceType === "focus") {
          if (prevMediaArea) this.evictMedia(client.sessionId, identity, prevMediaArea);
          const err: ServerErrorPayload = {
            code: "focus_zone",
            scope: "media",
            message: "Focus Zone — audio and video are paused here.",
          };
          client.send(MSG.error, err);
          return;
        }

        // Defense in depth: never issue a token for a restricted team_only slot to an outsider.
        if (!this.canSessionEnterSlot(client.sessionId, player, areaInfo.slot)) {
          const err: ServerErrorPayload = {
            code: "forbidden",
            scope: "media",
            message: "You do not have access to media in this area.",
          };
          client.send(MSG.error, err);
          return;
        }

        const canPublish =
          areaInfo.spaceType === "town_hall" ? player.isOwner || player.isSpeaker : true;

        try {
          const payload = await media.issueToken({
            officeId: this.roomId,
            areaId: requestedArea,
            identity,
            name: player.name,
            canPublish,
            allowScreenShare:
              canPublish && String(this.state.shares.get(requestedArea) ?? "") === client.sessionId,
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

    private canReadChannel(player: PlayerState, channelId: string): boolean {
      if (
        channelId === ANNOUNCEMENTS_CHANNEL_ID ||
        channelId === "ch-general" ||
        channelId === "office"
      ) {
        return true;
      }
      if (channelId.startsWith("ch-team-")) {
        const slug = channelId.slice("ch-team-".length);
        const team = this.teamsCache.find((t) => t.slug === slug);
        if (!team) return false;
        if (team.accessMode === "everyone") return true;
        return player.isOwner || player.isAdmin || player.teamId === team.id;
      }
      return false;
    }

    private canPostChannel(player: PlayerState, channelId: string): boolean {
      if (channelId === ANNOUNCEMENTS_CHANNEL_ID) {
        return player.isOwner || player.isAdmin;
      }
      return this.canReadChannel(player, channelId);
    }

    private async sendChatHistory(
      client: Client,
      scope: "office" | "area" | "channel" | "dm",
      areaId: string,
    ) {
      const lookupArea = scope === "office" ? "office" : areaId;
      try {
        const messages = await this.chatStore().listMessages(
          this.officeId,
          lookupArea,
          CHAT_HISTORY_ON_JOIN,
        );
        const payload: ChatHistoryPayload = { scope, areaId: lookupArea, messages };
        client.send(MSG.chatHistory, payload);
      } catch {
        console.log(`chat history failed office=${this.officeId} area=${lookupArea}`);
      }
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

    /** Validates join options, Supabase JWT, invite code, block list, remembered profile and team access. */
    override async onAuth(client: Client, options: unknown): Promise<VerifiedAuth> {
      const parsed = joinOptionsSchema.safeParse(options);
      if (!parsed.success) throw new ServerError(400, "invalid_join_options");
      const opts = parsed.data;

      if (!store.isConfigured()) {
        return {
          name: opts.name,
          avatarId: opts.avatarId,
          teamId: opts.teamId ?? null,
          userId: client.sessionId,
          isOwner: false,
          isAdmin: false,
          isAnonymous: true,
        };
      }

      if (!opts.accessToken) throw new ServerError(401, "unauthorized");
      const user = await store.verifyUser(opts.accessToken);
      if (!user) throw new ServerError(401, "unauthorized");

      if (opts.inviteCode) {
        const office = await store.findOfficeByInviteCode(opts.inviteCode);
        if (!office || office.id !== this.officeId) {
          throw new ServerError(403, "invalid_invite");
        }
        this.ownerId = office.ownerId;
      }

      // Always check block list BEFORE reading remembered member profile.
      const blocked = await store.isBlocked(this.officeId, user.userId);
      if (blocked) throw new ServerError(403, "blocked");

      const isOwner = !user.isAnonymous && this.ownerId !== null && user.userId === this.ownerId;
      const existingMember = await store.getMember(this.officeId, user.userId);
      const isAdmin = !user.isAnonymous && existingMember?.role === "admin";
      const teams = await store.listTeams(this.officeId);
      this.teamsCache = teams;

      // Resolve requested team id (if provided) or open team slug (never grants access to team_only).
      let resolvedTeamId: string | null = existingMember?.teamId ?? null;
      if (opts.teamId) {
        const target = teams.find((t) => t.id === opts.teamId);
        if (!target) {
          throw new ServerError(403, "team_forbidden");
        }
        if (
          !canJoinTeam(target, {
            isOwner,
            currentMemberTeamId: existingMember?.teamId ?? null,
            suppliedToken: opts.teamInviteToken,
          })
        ) {
          throw new ServerError(403, "team_forbidden");
        }
        resolvedTeamId = target.id;
      } else if (opts.teamSlug && !resolvedTeamId) {
        const target = teams.find((t) => t.slug === opts.teamSlug);
        // Only preselect open teams from a URL slug; unknown or team_only slugs fall back cleanly.
        if (target && target.accessMode === "everyone") {
          resolvedTeamId = target.id;
        } else if (
          target &&
          target.accessMode === "team_only" &&
          opts.teamInviteToken &&
          canJoinTeam(target, {
            isOwner,
            currentMemberTeamId: null,
            suppliedToken: opts.teamInviteToken,
          })
        ) {
          resolvedTeamId = target.id;
        }
      }

      // Persist/update remembered member profile (role always computed server-side).
      const saved = await store.upsertMember({
        officeId: this.officeId,
        userId: user.userId,
        displayName: opts.name,
        avatarId: opts.avatarId,
        teamId: resolvedTeamId,
        role: isOwner ? "owner" : isAdmin ? "admin" : "member",
      });

      return {
        name: saved.displayName,
        avatarId: saved.avatarId,
        teamId: saved.teamId,
        userId: user.userId,
        isOwner,
        isAdmin,
        isAnonymous: user.isAnonymous,
      };
    }

    override onJoin(client: Client, _options: unknown, auth: VerifiedAuth) {
      // Evict any stale or dropped duplicate session for the same authenticated userId immediately
      // (e.g. after a sudden browser refresh before the 30s reconnect window expires).
      let restoredSpot: { x: number; y: number } | null = null;
      if (store.isConfigured()) {
        for (const [oldSid, existing] of [...this.state.players.entries()]) {
          if (oldSid === client.sessionId || existing.userId !== auth.userId) continue;
          const map = this.currentMap();
          if (!isBoxBlocked(map, existing.x, existing.y)) {
            restoredSpot = { x: existing.x, y: existing.y };
          }
          this.forcedDisconnects.add(oldSid);
          this.releaseSeat(oldSid, false);
          const pending = this.pendingReconnections.get(oldSid);
          if (pending) {
            this.pendingReconnections.delete(oldSid);
            pending.reject();
          }
          const oldClient = this.clients.find((c) => c.sessionId === oldSid);
          if (oldClient) oldClient.leave(4005);
          for (const [areaId, holder] of [...this.state.shares.entries()]) {
            if (String(holder) === oldSid) {
              this.releaseShare(oldSid, existing.userId, areaId, false);
            }
          }
          const activeArea = this.activeMediaArea.get(oldSid);
          if (activeArea) this.evictMedia(oldSid, existing.userId, activeArea);
          this.tokenLimiter.delete(oldSid);
          this.chatLimiter.delete(oldSid);
          this.authBySession.delete(oldSid);
          this.lastActivity.delete(oldSid);
          this.state.players.delete(oldSid);
          this.motion.delete(oldSid);
          console.log(
            `evicted duplicate session office=${this.officeId} old=${oldSid} new=${client.sessionId}`,
          );
        }
      }

      const taken = [...this.state.players.values()].map((p) => ({ x: p.x, y: p.y }));
      const slots = resolveOfficeSlots(
        this.templateId,
        this.layoutConfig,
        this.teamsCache.map(toPublicTeam),
      );
      const map = this.currentMap();
      const defaultEntry =
        this.layoutConfig.entryPoint &&
        !isBoxBlocked(map, this.layoutConfig.entryPoint.x, this.layoutConfig.entryPoint.y)
          ? this.layoutConfig.entryPoint
          : map.spawn;
      const targetSpawn = restoredSpot ?? findTeamSpawnPoint(slots, auth.teamId, defaultEntry);
      const spot = restoredSpot ?? pickSpawnNear(map, targetSpawn, taken);
      const player = new PlayerState();
      player.userId = auth.userId;
      player.name = auth.name;
      player.avatarId = auth.avatarId;
      player.teamId = auth.teamId ?? "";
      player.isOwner = auth.isOwner;
      player.isAdmin = auth.isAdmin;
      player.status = "free";
      player.x = spot.x;
      player.y = spot.y;
      player.areaId = effectiveAreaAt(map, slots, spot.x, spot.y).areaId;
      this.state.players.set(client.sessionId, player);
      this.authBySession.set(client.sessionId, auth);
      this.motion.set(client.sessionId, { budget: createMoveBudget(Date.now()), epoch: 0 });
      this.touch(client.sessionId);
      client.send(MSG.officeConfig, this.buildConfigPayload());
      if (this.editorLock) {
        client.send(MSG.editorLockState, this.getEditorLockPayload());
      }
      void this.sendChatHistory(client, "office", "office");
      void this.sendChatHistory(client, "area", player.areaId);
      void this.sendChatHistory(client, "channel", ANNOUNCEMENTS_CHANNEL_ID);
      console.log(
        `join office=${this.officeId} session=${client.sessionId} people=${this.state.players.size}`,
      );
    }

    override onDrop(client: Client, code?: number) {
      if (this.forcedDisconnects.has(client.sessionId)) return;
      const dropped = this.state.players.get(client.sessionId);
      if (!dropped) return;
      this.releaseSeat(client.sessionId, false);
      this.releaseObjectLocksFor(client.sessionId);
      dropped.emote = "";
      dropped.voiceLevel = 0;
      const deferred = this.allowReconnection(client, reconnectWindowS);
      this.pendingReconnections.set(client.sessionId, deferred);
      void deferred
        .catch(() => {})
        .finally(() => {
          if (this.pendingReconnections.get(client.sessionId) === deferred) {
            this.pendingReconnections.delete(client.sessionId);
          }
        });
      console.log(
        `drop office=${this.officeId} session=${client.sessionId} code=${code ?? "n/a"} window=${reconnectWindowS}s`,
      );
    }

    override onReconnect(client: Client) {
      this.pendingReconnections.delete(client.sessionId);
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.touch(client.sessionId);
      // Reset move budget so re-syncing after a drop never triggers a spurious speed rejection.
      const motion = this.motion.get(client.sessionId);
      if (motion) motion.budget = createMoveBudget(Date.now());
      void this.sendChatHistory(client, "office", "office");
      void this.sendChatHistory(client, "area", player.areaId);
      void this.sendChatHistory(client, "channel", ANNOUNCEMENTS_CHANNEL_ID);
      console.log(`reconnect office=${this.officeId} session=${client.sessionId}`);
    }

    override onLeave(client: Client, code?: number) {
      if (this.editorLock && this.editorLock.sessionId === client.sessionId) {
        this.editorLock = null;
        this.broadcastEditorLock();
      }
      this.releaseSeat(client.sessionId, false);
      this.releaseObjectLocksFor(client.sessionId);
      const ht = this.heldItemTimers.get(client.sessionId);
      if (ht) {
        clearTimeout(ht);
        this.heldItemTimers.delete(client.sessionId);
      }
      this.pendingReconnections.delete(client.sessionId);
      this.admittedPasses.delete(client.sessionId);
      const et = this.emoteTimers.get(client.sessionId);
      if (et) {
        clearTimeout(et);
        this.emoteTimers.delete(client.sessionId);
      }
      for (const [kid, k] of [...this.pendingKnocks.entries()]) {
        if (k.knockerSessionId === client.sessionId) {
          clearTimeout(k.timer);
          this.pendingKnocks.delete(kid);
        }
      }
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
      this.chatLimiter.delete(client.sessionId);
      this.authBySession.delete(client.sessionId);
      this.lastActivity.delete(client.sessionId);
      this.forcedDisconnects.delete(client.sessionId);
      this.state.players.delete(client.sessionId);
      this.motion.delete(client.sessionId);
      if (this.isDemo && this.state.players.size === 0) {
        void this.pruneDemoChat();
      }
      console.log(
        `leave office=${this.officeId} session=${client.sessionId} code=${code ?? "n/a"}`,
      );
    }
  };
}

export const OfficeRoom = createOfficeRoom();
