import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  AVATAR_COUNT,
  AVATAR_FRAMES,
  CONNECT_RADIUS,
  DEMO_BOT,
  DISCONNECT_RADIUS,
  MOVE_SEND_HZ,
  MSG,
  PLAYER_SPEED,
  TILE_SIZE,
  areaAt,
  canEnterSlot,
  findPath,
  moveWithSlide,
  officeMap,
  officeMapJson,
  resolveOfficeSlots,
  slotAt,
  tilesV2,
  zoneNameAt,
  type Direction,
  type FloorTheme,
  type LayoutConfig,
  type MoveCorrection,
  type OfficeConfigPayload,
  type OfficeState,
  type PublicTeamInfo,
  type ResolvedSlot,
  type Status,
  type TemplateId,
  type Vec2,
} from "@nearspace/shared";
import type { GameBus } from "./events";

export interface SceneData {
  room: Room<OfficeState>;
  bus: GameBus;
  isDemo?: boolean;
  officeName?: string;
  floorTheme?: FloorTheme;
  templateId?: TemplateId;
  teams?: PublicTeamInfo[];
  layoutConfig?: LayoutConfig;
}

/** Rows of the avatar sheet, in order. */
const DIR_ROW: Record<Direction, number> = { down: 0, left: 1, right: 2, up: 3 };
const SHEET_COLUMNS = AVATAR_COUNT * AVATAR_FRAMES;
const frameOf = (avatarId: number, dir: Direction, step: number) =>
  DIR_ROW[dir] * SHEET_COLUMNS +
  Math.max(0, Math.min(AVATAR_COUNT - 1, avatarId)) * AVATAR_FRAMES +
  step;

const IDX = tilesV2.index as Record<string, number>;
const tileId = (key: string): number => IDX[key] ?? 0;

const THEME_FLOOR: Record<FloorTheme, [string, string]> = {
  warm: ["FLOOR_WARM_A", "FLOOR_WARM_B"],
  slate: ["FLOOR_SLATE_A", "FLOOR_SLATE_B"],
  studio: ["FLOOR_STUDIO_A", "FLOOR_STUDIO_B"],
};

const THEME_BG: Record<FloorTheme, string> = {
  warm: "#e3d4bc",
  slate: "#c8ced6",
  studio: "#eae6de",
};

const STATUS_COLORS: Record<Status, number> = {
  free: 0x10b981,
  busy: 0xef4444,
  away: 0xf59e0b,
};

/** How quickly remote avatars catch up with the server position (per second). */
const REMOTE_CATCHUP = 14;
const DOOR_OPEN_RADIUS = 74;
const DRAG_THRESHOLD_PX = 8;
const PAN_RECENTER_MS = 4000;

interface Figure {
  sprite: Phaser.GameObjects.Sprite;
  label: Phaser.GameObjects.Text;
  statusDot: Phaser.GameObjects.Arc;
  avatarId: number;
  dir: Direction;
  moving: boolean;
  status: Status;
}

interface DoorVisual {
  cx: number;
  cy: number;
  left: Phaser.GameObjects.Image;
  right: Phaser.GameObjects.Image;
  open: boolean;
}

function getTileLayer(name: string): number[] | undefined {
  const layer = officeMapJson.layers.find((l) => l.type === "tilelayer" && l.name === name);
  return layer && layer.type === "tilelayer" ? layer.data : undefined;
}

export class OfficeScene extends Phaser.Scene {
  private room!: Room<OfficeState>;
  private bus!: GameBus;
  private isDemo = false;
  private officeName = "Nearspace HQ";
  private currentTheme: FloorTheme = "warm";
  private templateId: TemplateId = "company";
  private teams: PublicTeamInfo[] = [];
  private layoutConfig: LayoutConfig = { slots: {} };
  private resolvedSlots: ResolvedSlot[] = [];
  private admittedSlots = new Set<string>();
  private manageMode = false;

  private floorTiles: { img: Phaser.GameObjects.Image; tx: number; ty: number }[] = [];
  private doors: DoorVisual[] = [];
  private slotLabels = new Map<string, Phaser.GameObjects.Text>();
  private slotOutlines: Phaser.GameObjects.Rectangle[] = [];
  private me!: Figure;
  private proximityRing!: Phaser.GameObjects.Arc;
  private ringAlpha = 0;
  private botPulse?: Phaser.GameObjects.Arc;
  private pos: Vec2 = { x: 0, y: 0 };
  private dir: Direction = "down";
  private epoch = 0;
  private seq = 0;
  private path: Vec2[] = [];
  private lastSentAt = 0;
  private lastSent = { x: NaN, y: NaN, moving: false, dir: "down" as Direction };
  private lastHudAt = 0;
  private keys!: Record<"W" | "A" | "S" | "D", Phaser.Input.Keyboard.Key>;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private others = new Map<string, Figure>();
  private privateLabels = new Map<string, Phaser.GameObjects.Text>();
  private baseZoom = 1.45;
  private userZoomOffset = 0;
  private targetZoom = 1.45;
  private isPointerDown = false;
  private isDraggingCamera = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastMoveAt = 0;
  private targetScrollX = 0;
  private targetScrollY = 0;
  private panVelX = 0;
  private panVelY = 0;
  private exploringCamera = false;
  private recentering = false;
  private recenterTimer?: Phaser.Time.TimerEvent;

  constructor() {
    super("office");
  }

  init(data: SceneData) {
    this.room = data.room;
    this.bus = data.bus;
    this.isDemo = Boolean(data.isDemo);
    this.officeName = data.officeName?.trim() || "Nearspace HQ";
    this.currentTheme = data.floorTheme ?? "warm";
    this.templateId = data.templateId ?? "company";
    this.teams = data.teams ?? [];
    this.layoutConfig = data.layoutConfig ?? { slots: {} };
    this.resolvedSlots = resolveOfficeSlots(this.templateId, this.layoutConfig, this.teams);
  }

  preload() {
    this.load.spritesheet("tilesV2", "/assets/office-tiles-v2.png", {
      frameWidth: TILE_SIZE,
      frameHeight: TILE_SIZE,
    });
    this.load.spritesheet("avatarsV2", "/assets/avatars-v2.png", {
      frameWidth: TILE_SIZE,
      frameHeight: TILE_SIZE,
    });
  }

  private minFillZoom() {
    const zX = this.scale.width / officeMap.widthPx;
    const zY = this.scale.height / officeMap.heightPx;
    return Math.max(zX, zY, 1);
  }

  private applyZoom(immediate = false) {
    const minZ = this.minFillZoom();
    const base = Math.max(this.baseZoom, minZ);
    const minOffset = minZ - base;
    const maxOffset = 3.2 - base;
    this.userZoomOffset = Math.max(minOffset, Math.min(maxOffset, this.userZoomOffset));
    this.targetZoom = Math.max(minZ, Math.min(3.2, base + this.userZoomOffset));
    if (immediate) {
      this.cameras.main.setZoom(this.targetZoom);
    }
  }

  private clampScroll(sx: number, sy: number) {
    const cam = this.cameras.main;
    const halfW = cam.width / 2;
    const halfH = cam.height / 2;
    const viewW = cam.width / cam.zoom;
    const viewH = cam.height / cam.zoom;
    const minX = viewW / 2 - halfW;
    const maxX = Math.max(minX, officeMap.widthPx - viewW / 2 - halfW);
    const minY = viewH / 2 - halfH;
    const maxY = Math.max(minY, officeMap.heightPx - viewH / 2 - halfH);
    return {
      x: Math.max(minX, Math.min(maxX, sx)),
      y: Math.max(minY, Math.min(maxY, sy)),
    };
  }

  private resumeFollow() {
    this.recenterTimer?.remove(false);
    this.recenterTimer = undefined;
    this.panVelX = 0;
    this.panVelY = 0;
    if (this.exploringCamera) {
      this.exploringCamera = false;
      this.recentering = true;
    }
    this.input.setDefaultCursor("default");
  }

  private scheduleRecenter() {
    this.recenterTimer?.remove(false);
    this.recenterTimer = this.time.delayedCall(PAN_RECENTER_MS, () => {
      this.resumeFollow();
    });
  }

  create() {
    const W = officeMap.tilesWide;
    const H = officeMap.tilesHigh;
    const warmAGid = tileId("FLOOR_WARM_A") + 1;
    const warmBGid = tileId("FLOOR_WARM_B") + 1;
    const [fa, fb] = THEME_FLOOR[this.currentTheme];

    // 1. Floor layer (swappable theme tiles tagged in floorTiles)
    const floorData = getTileLayer("floor") ?? [];
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const gid = floorData[ty * W + tx] ?? 0;
        if (gid === 0) continue;
        const isThemeable = gid === warmAGid || gid === warmBGid;
        const frame = isThemeable ? tileId((tx + ty) % 2 === 0 ? fa : fb) : gid - 1;
        const img = this.add
          .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", frame)
          .setDisplaySize(TILE_SIZE + 0.6, TILE_SIZE + 0.6)
          .setDepth(0);
        if (isThemeable) this.floorTiles.push({ img, tx, ty });
      }
    }

    // 2. Non-blocking flat decor layer (rugs, wall shadow, welcome mat)
    const decorData = getTileLayer("decor") ?? [];
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const gid = decorData[ty * W + tx] ?? 0;
        if (gid === 0) continue;
        this.add
          .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", gid - 1)
          .setDisplaySize(TILE_SIZE + 0.6, TILE_SIZE + 0.6)
          .setDepth(gid - 1 === tileId("SHADOW_WALL") ? 3 : 1);
      }
    }

    // 3. Y-depth sorted blocking layers: walls & furniture
    const wallsData = getTileLayer("walls") ?? [];
    const glassVGid = tileId("GLASS_V") + 1;
    const wallCapGid = tileId("WALL_CAP") + 1;
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const gid = wallsData[ty * W + tx] ?? 0;
        if (gid === 0) continue;
        const depth =
          ty === 0
            ? TILE_SIZE
            : gid === wallCapGid
              ? officeMap.heightPx + 10
              : gid === glassVGid
                ? (ty + 1) * TILE_SIZE - 1
                : (ty + 1) * TILE_SIZE;
        this.add
          .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", gid - 1)
          .setDepth(depth);
      }
    }

    const furnitureData = getTileLayer("furniture") ?? [];
    const dividerSet = new Set([
      tileId("DIVIDER_BLUE") + 1,
      tileId("DIVIDER_SAGE") + 1,
      tileId("DIVIDER_RUST") + 1,
      tileId("DIVIDER_GOLD") + 1,
    ]);
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const gid = furnitureData[ty * W + tx] ?? 0;
        if (gid === 0) continue;
        const depth = dividerSet.has(gid) ? ty * TILE_SIZE + 22 : (ty + 1) * TILE_SIZE;
        this.add
          .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", gid - 1)
          .setDepth(depth);
      }
    }

    // 4. Non-blocking chairs (rendered slightly behind avatars standing on the seat)
    const chairsData = getTileLayer("chairs") ?? [];
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const gid = chairsData[ty * W + tx] ?? 0;
        if (gid === 0) continue;
        this.add
          .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", gid - 1)
          .setDepth(ty * TILE_SIZE + 14);
      }
    }

    // 5. Animated sliding glass doors on private rooms
    for (const d of officeMap.doors) {
      const tx = Math.floor(d.x / TILE_SIZE);
      const ty = Math.floor(d.y / TILE_SIZE);
      const left = this.add
        .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", tileId("DOOR_CLOSED_L"))
        .setDepth((ty + 1) * TILE_SIZE);
      const right = this.add
        .image((tx + 1) * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", tileId("DOOR_CLOSED_R"))
        .setDepth((ty + 1) * TILE_SIZE);
      this.doors.push({
        cx: d.x + d.width / 2,
        cy: d.y + d.height / 2,
        left,
        right,
        open: false,
      });
    }

    // 6. Crisp, unclipped zone & room signs (live-updatable when owner edits teams or slots)
    this.renderSlotSigns();

    // 7. Create idle breathing + walk animations for all 14 avatars
    for (let a = 0; a < AVATAR_COUNT; a++) {
      for (const dir of Object.keys(DIR_ROW) as Direction[]) {
        this.anims.create({
          key: `idle-${a}-${dir}`,
          frames: [0, 1].map((s) => ({ key: "avatarsV2", frame: frameOf(a, dir, s) })),
          frameRate: 1.8,
          repeat: -1,
        });
        this.anims.create({
          key: `walk-${a}-${dir}`,
          frames: [2, 0, 3, 0].map((s) => ({ key: "avatarsV2", frame: frameOf(a, dir, s) })),
          frameRate: 8,
          repeat: -1,
        });
      }
    }

    // 8. Labelled local audio bot for solo demo visitors (zero LiveKit minutes)
    if (this.isDemo) {
      this.botPulse = this.add
        .circle(DEMO_BOT.x, DEMO_BOT.y - 4, 20, 0x10b981, 0.14)
        .setStrokeStyle(1.5, 0x10b981, 0.7)
        .setDepth(DEMO_BOT.y + 1);
      const bot = this.makeFigure(DEMO_BOT.name, DEMO_BOT.avatarId, "free");
      bot.label.setStyle({ backgroundColor: "#0f766ee6", color: "#ffffff" });
      this.placeFigure(bot, DEMO_BOT.x, DEMO_BOT.y);
      this.tweens.add({
        targets: this.botPulse,
        scale: { from: 0.9, to: 1.85 },
        alpha: { from: 0.75, to: 0 },
        duration: 1800,
        repeat: -1,
        ease: "Sine.easeOut",
      });
    }

    // 9. Self avatar + subtle fading proximity ring
    const self = this.room.state.players.get(this.room.sessionId);
    this.pos = { x: self?.x ?? officeMap.spawn.x, y: self?.y ?? officeMap.spawn.y };
    this.proximityRing = this.add
      .circle(this.pos.x, this.pos.y, CONNECT_RADIUS, 0x2f6fed, 0.05)
      .setStrokeStyle(1.5, 0x2f6fed, 0.35)
      .setAlpha(0)
      .setDepth(4);
    this.me = this.makeFigure(
      self?.name ?? "You",
      self?.avatarId ?? 0,
      ((self?.status as Status) || "free") as Status,
    );
    this.placeFigure(this.me, this.pos.x, this.pos.y);

    // 10. Camera fills 100% of window, follows avatar smoothly with zoom controls
    this.cameras.main.setBounds(0, 0, officeMap.widthPx, officeMap.heightPx);
    this.cameras.main.centerOn(this.pos.x, this.pos.y);
    this.cameras.main.startFollow(this.me.sprite, true, 0.14, 0.14);
    this.cameras.main.setBackgroundColor(THEME_BG[this.currentTheme]);
    this.cameras.main.roundPixels = true;
    this.baseZoom =
      this.templateId === "studio" ? 1.65 : this.templateId === "campus" ? 1.35 : 1.45;
    this.applyZoom(true);
    this.scale.on("resize", () => this.applyZoom(true));

    const kb = this.input.keyboard;
    if (!kb) throw new Error("keyboard input unavailable");
    kb.disableGlobalCapture();
    this.cursors = kb.createCursorKeys();
    this.keys = kb.addKeys("W,A,S,D", false) as typeof this.keys;
    kb.removeCapture([
      Phaser.Input.Keyboard.KeyCodes.W,
      Phaser.Input.Keyboard.KeyCodes.A,
      Phaser.Input.Keyboard.KeyCodes.S,
      Phaser.Input.Keyboard.KeyCodes.D,
      Phaser.Input.Keyboard.KeyCodes.UP,
      Phaser.Input.Keyboard.KeyCodes.DOWN,
      Phaser.Input.Keyboard.KeyCodes.LEFT,
      Phaser.Input.Keyboard.KeyCodes.RIGHT,
      Phaser.Input.Keyboard.KeyCodes.SPACE,
    ]);

    // Left-click hold + drag pans/explores the map with smooth inertia, then glides back to avatar.
    // Quick left-click without dragging still triggers click-to-move.
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (!pointer.leftButtonDown() || this.isTypingInInput()) return;
      this.isPointerDown = true;
      this.isDraggingCamera = false;
      this.dragStartX = pointer.x;
      this.dragStartY = pointer.y;
      this.lastPointerX = pointer.x;
      this.lastPointerY = pointer.y;
      this.lastMoveAt = performance.now();
      this.panVelX = 0;
      this.panVelY = 0;
    });

    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      if (!this.isPointerDown) return;
      if (!pointer.leftButtonDown()) {
        this.isPointerDown = false;
        if (this.isDraggingCamera) {
          this.isDraggingCamera = false;
          this.input.setDefaultCursor("default");
          this.scheduleRecenter();
        }
        return;
      }
      const cam = this.cameras.main;
      if (!this.isDraggingCamera) {
        const dist = Math.hypot(pointer.x - this.dragStartX, pointer.y - this.dragStartY);
        if (dist < DRAG_THRESHOLD_PX) return;
        this.isDraggingCamera = true;
        this.exploringCamera = true;
        this.recentering = false;
        this.recenterTimer?.remove(false);
        this.recenterTimer = undefined;
        cam.stopFollow();
        this.targetScrollX = cam.scrollX;
        this.targetScrollY = cam.scrollY;
        this.lastMoveAt = performance.now();
        this.input.setDefaultCursor("grabbing");
      }
      const now = performance.now();
      const dtSec = Math.max(0.008, (now - this.lastMoveAt) / 1000);
      const dx = (pointer.x - this.lastPointerX) / cam.zoom;
      const dy = (pointer.y - this.lastPointerY) / cam.zoom;
      const clamped = this.clampScroll(this.targetScrollX - dx, this.targetScrollY - dy);
      this.targetScrollX = clamped.x;
      this.targetScrollY = clamped.y;
      // Blend velocity for smooth inertial sliding on release.
      const instVx = -dx / dtSec;
      const instVy = -dy / dtSec;
      this.panVelX = this.panVelX * 0.65 + instVx * 0.35;
      this.panVelY = this.panVelY * 0.65 + instVy * 0.35;
      this.lastPointerX = pointer.x;
      this.lastPointerY = pointer.y;
      this.lastMoveAt = now;
    });

    const finishPointer = (pointer: Phaser.Input.Pointer, allowMove: boolean) => {
      if (!this.isPointerDown) return;
      this.isPointerDown = false;
      if (this.isDraggingCamera) {
        this.isDraggingCamera = false;
        this.input.setDefaultCursor("default");
        // If pointer paused before release, dampen residual inertia so it doesn't jump.
        if (performance.now() - this.lastMoveAt > 90) {
          this.panVelX = 0;
          this.panVelY = 0;
        }
        this.scheduleRecenter();
        return;
      }
      if (allowMove && !this.isTypingInInput()) {
        const destSlot = slotAt(this.resolvedSlots, pointer.worldX, pointer.worldY);
        if (this.manageMode) {
          if (destSlot) {
            this.bus.emit("slotClicked", { slotId: destSlot.id });
          }
          return;
        }
        const selfPlayer = this.room.state.players.get(this.room.sessionId);
        if (
          destSlot &&
          selfPlayer &&
          !this.admittedSlots.has(destSlot.id) &&
          !canEnterSlot(destSlot, {
            isOwner: selfPlayer.isOwner,
            teamId: selfPlayer.teamId || null,
          })
        ) {
          this.bus.emit("restrictedSlotClicked", { slotId: destSlot.id, slotName: destSlot.name });
          return;
        }
        this.resumeFollow();
        this.path = findPath(officeMap, this.pos, { x: pointer.worldX, y: pointer.worldY });
      }
    };

    this.input.on("pointerup", (pointer: Phaser.Input.Pointer) => finishPointer(pointer, true));
    this.input.on("pointerupoutside", (pointer: Phaser.Input.Pointer) =>
      finishPointer(pointer, false),
    );

    // Scroll wheel zooms in and out with smooth exponential easing.
    this.input.on(
      "wheel",
      (
        _pointer: Phaser.Input.Pointer,
        _gameObjects: Phaser.GameObjects.GameObject[],
        _deltaX: number,
        deltaY: number,
      ) => {
        if (this.isTypingInInput() || deltaY === 0) return;
        const step = deltaY < 0 ? 0.18 : -0.18;
        this.userZoomOffset += step;
        this.applyZoom(false);
        if (this.exploringCamera && !this.isDraggingCamera) {
          this.scheduleRecenter();
        }
      },
    );

    this.room.onMessage(MSG.moveCorrect, (fix: MoveCorrection) => {
      this.pos = { x: fix.x, y: fix.y };
      this.epoch = fix.epoch;
      this.path = [];
    });

    const offReconnect = this.bus.on("reconnected", () => {
      const p = this.room.state.players.get(this.room.sessionId);
      if (p) {
        this.pos = { x: p.x, y: p.y };
        this.dir = (p.direction as Direction) || "down";
      }
      this.path = [];
      this.lastSent = { x: NaN, y: NaN, moving: false, dir: this.dir };
    });

    const offTheme = this.bus.on("setFloorTheme", (theme) => {
      this.currentTheme = theme;
      this.cameras.main.setBackgroundColor(THEME_BG[theme]);
      const [a, b] = THEME_FLOOR[theme];
      for (const ft of this.floorTiles) {
        ft.img.setFrame(tileId((ft.tx + ft.ty) % 2 === 0 ? a : b));
      }
    });

    const offZoom = this.bus.on("setZoom", (delta) => {
      if (delta === "fit") {
        this.userZoomOffset = this.minFillZoom() - Math.max(this.baseZoom, this.minFillZoom());
      } else {
        this.userZoomOffset = Math.max(-0.8, Math.min(1.6, this.userZoomOffset + delta));
      }
      this.applyZoom();
    });

    const offWalkTo = this.bus.on("walkTo", (target) => {
      // Never walk into a closed team_only slot that belongs to another team.
      const selfPlayer = this.room.state.players.get(this.room.sessionId);
      if (selfPlayer && !selfPlayer.isOwner) {
        const restricted = this.resolvedSlots.find(
          (s) =>
            s.isClosed &&
            s.accessMode === "team_only" &&
            target.x >= s.x &&
            target.x < s.x + s.width &&
            target.y >= s.y &&
            target.y < s.y + s.height &&
            (!s.teamId || selfPlayer.teamId !== s.teamId),
        );
        if (restricted) return;
      }
      const nextPath = findPath(officeMap, this.pos, target);
      if (nextPath.length > 0) {
        this.resumeFollow();
        this.path = nextPath;
      }
    });

    const offConfig = this.bus.on("officeConfig", (cfg: OfficeConfigPayload) => {
      this.templateId = cfg.templateId;
      this.teams = cfg.teams;
      this.layoutConfig = cfg.layoutConfig;
      this.resolvedSlots = resolveOfficeSlots(this.templateId, this.layoutConfig, this.teams);
      this.renderSlotSigns();
    });

    const offAdmit = this.bus.on("admitSlot", (slotId) => {
      this.admittedSlots.add(slotId);
    });

    const offManage = this.bus.on("setManageMode", (enabled) => {
      this.manageMode = enabled;
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.recenterTimer?.remove(false);
      this.recenterTimer = undefined;
      offReconnect();
      offTheme();
      offZoom();
      offWalkTo();
      offConfig();
      offAdmit();
      offManage();
    });
  }

  private renderSlotSigns() {
    for (const t of this.slotLabels.values()) t.destroy();
    this.slotLabels.clear();
    this.privateLabels.clear();
    for (const r of this.slotOutlines) r.destroy();
    this.slotOutlines = [];

    for (const s of this.resolvedSlots) {
      // Visual boundary for closed team areas / town halls on the open floor
      if (s.areaId === "open" && (s.isClosed || s.spaceType === "town_hall")) {
        const colorNum = parseInt((s.color || "#2f6fed").replace("#", ""), 16);
        const rect = this.add
          .rectangle(
            s.x + s.width / 2,
            s.y + s.height / 2,
            s.width - 4,
            s.height - 4,
            colorNum,
            s.spaceType === "town_hall" ? 0.06 : 0.08,
          )
          .setStrokeStyle(2.5, colorNum, 0.7)
          .setDepth(5);
        this.slotOutlines.push(rect);
      }
      if (s.areaId !== "open") {
        const sign = this.add
          .text(s.x + s.width / 2, s.y + s.height + 26, `${s.name} · Closed (0)`, {
            fontFamily: "system-ui, sans-serif",
            fontSize: "10px",
            fontStyle: "bold",
            color: s.color || "#1e3a8a",
            backgroundColor: "#ffffffee",
            padding: { x: 6, y: 2 },
            resolution: 2,
          })
          .setOrigin(0.5, 0)
          .setDepth(1500);
        this.privateLabels.set(s.areaId, sign);
        this.slotLabels.set(s.id, sign);
      } else if (s.spaceType === "reception") {
        const sign = this.add
          .text(s.x + 3.5 * TILE_SIZE, s.y + 1.15 * TILE_SIZE, `${this.officeName} · RECEPTION`, {
            fontFamily: "system-ui, sans-serif",
            fontSize: "9.5px",
            fontStyle: "bold",
            color: "#5b4128",
            backgroundColor: "#fff8e8ee",
            padding: { x: 6, y: 2 },
            resolution: 2,
          })
          .setOrigin(0.5, 0)
          .setDepth(1450);
        this.slotLabels.set(s.id, sign);
      } else if (s.spaceType === "focus") {
        const sign = this.add
          .text(s.x + s.width / 2, s.y + s.height - 8, `${s.name} · Quiet`, {
            fontFamily: "system-ui, sans-serif",
            fontSize: "9.5px",
            fontStyle: "bold",
            color: "#14532d",
            backgroundColor: "#f0fdf4ee",
            padding: { x: 6, y: 2 },
            resolution: 2,
          })
          .setOrigin(0.5, 1)
          .setDepth(1450);
        this.slotLabels.set(s.id, sign);
      } else {
        const labelY =
          s.spaceType === "lounge" || s.spaceType === "town_hall"
            ? s.y + 12
            : s.spaceType === "cafeteria"
              ? s.y + 10
              : s.id === "team-3"
                ? s.y + 28
                : s.y + 42;
        const suffix = s.isClosed ? (s.accessMode === "team_only" ? " · LOCKED" : " · CLOSED") : "";
        const sign = this.add
          .text(s.x + s.width / 2, labelY, `${s.name.toUpperCase()}${suffix}`, {
            fontFamily: "system-ui, sans-serif",
            fontSize: "9.5px",
            fontStyle: "bold",
            color: s.color || "#374151",
            backgroundColor: "#ffffffea",
            padding: { x: 6, y: 2 },
            resolution: 2,
          })
          .setOrigin(0.5, 0)
          .setDepth(1450);
        this.slotLabels.set(s.id, sign);
      }
    }
  }

  private makeFigure(name: string, avatarId: number, status: Status = "free"): Figure {
    const safeAvatar = Math.max(0, Math.min(AVATAR_COUNT - 1, avatarId));
    const sprite = this.add.sprite(0, 0, "avatarsV2", frameOf(safeAvatar, "down", 0));
    sprite.play(`idle-${safeAvatar}-down`);
    const label = this.add
      .text(0, 0, name, {
        fontFamily: "system-ui, sans-serif",
        fontSize: "9.5px",
        fontStyle: "bold",
        color: "#ffffff",
        backgroundColor: "#18181bd9",
        padding: { x: 4, y: 1.5 },
        resolution: 2,
      })
      .setOrigin(0.5, 1)
      .setDepth(2000);
    const statusDot = this.add
      .circle(0, 0, 2.6, STATUS_COLORS[status])
      .setStrokeStyle(1, 0x18181b)
      .setDepth(2001);
    return { sprite, label, statusDot, avatarId: safeAvatar, dir: "down", moving: false, status };
  }

  private placeFigure(f: Figure, x: number, y: number) {
    // Feet sit on (x, y); Y-depth sorting places avatars behind/in front of furniture accurately.
    f.sprite.setPosition(x, y - 10).setDepth(y);
    f.label.setPosition(x, y - 30);
    f.statusDot.setPosition(x - f.label.width / 2 - 4, f.label.y - f.label.height / 2);
  }

  private show(f: Figure, dir: Direction, moving: boolean) {
    const animKey = `${moving ? "walk" : "idle"}-${f.avatarId}-${dir}`;
    if (this.anims.exists(animKey)) {
      f.sprite.play({ key: animKey, repeat: -1 }, true);
    } else {
      f.sprite.stop();
      f.sprite.setFrame(frameOf(f.avatarId, dir, 0));
    }
    f.dir = dir;
    f.moving = moving;
  }

  override update(time: number, deltaMs: number) {
    this.updateSelf(time, deltaMs);
    this.updateCamera(deltaMs);
    this.updateOthers(deltaMs);
    this.updateDoors();
    this.updateProximityRing(deltaMs);
    this.updateHud(time);
  }

  private updateCamera(deltaMs: number) {
    const dt = Math.min(deltaMs, 60) / 1000;
    const cam = this.cameras.main;

    // 1. Lenis-style exponential zoom interpolation
    const zoomDiff = this.targetZoom - cam.zoom;
    if (Math.abs(zoomDiff) > 0.001) {
      cam.setZoom(cam.zoom + zoomDiff * (1 - Math.exp(-dt * 12)));
    } else if (zoomDiff !== 0) {
      cam.setZoom(this.targetZoom);
    }

    // 2. Smooth drag-to-explore + inertial sliding after release
    if (this.exploringCamera) {
      if (!this.isDraggingCamera && (Math.abs(this.panVelX) > 4 || Math.abs(this.panVelY) > 4)) {
        const clamped = this.clampScroll(
          this.targetScrollX + this.panVelX * dt,
          this.targetScrollY + this.panVelY * dt,
        );
        this.targetScrollX = clamped.x;
        this.targetScrollY = clamped.y;
        const decay = Math.exp(-dt * 5.2);
        this.panVelX *= decay;
        this.panVelY *= decay;
      } else if (!this.isDraggingCamera) {
        this.panVelX = 0;
        this.panVelY = 0;
      }
      const damp = 1 - Math.exp(-dt * (this.isDraggingCamera ? 20 : 11));
      cam.scrollX += (this.targetScrollX - cam.scrollX) * damp;
      cam.scrollY += (this.targetScrollY - cam.scrollY) * damp;
      return;
    }

    // 3. Smooth eased glide back to center on the character before handing off to startFollow
    if (this.recentering) {
      const desired = this.clampScroll(
        this.me.sprite.x - cam.width / 2,
        this.me.sprite.y - cam.height / 2,
      );
      const glide = 1 - Math.exp(-dt * 6.5);
      cam.scrollX += (desired.x - cam.scrollX) * glide;
      cam.scrollY += (desired.y - cam.scrollY) * glide;
      if (Math.hypot(desired.x - cam.scrollX, desired.y - cam.scrollY) < 1.5) {
        this.recentering = false;
        cam.startFollow(this.me.sprite, true, 0.12, 0.12);
      }
    }
  }

  private isTypingInInput(): boolean {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement)) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }

  private updateSelf(time: number, deltaMs: number) {
    const dt = Math.min(deltaMs, 100) / 1000;
    const typing = this.isTypingInInput();
    let vx = 0;
    let vy = 0;
    if (!typing) {
      if (this.cursors.left.isDown || this.keys.A.isDown) vx -= 1;
      if (this.cursors.right.isDown || this.keys.D.isDown) vx += 1;
      if (this.cursors.up.isDown || this.keys.W.isDown) vy -= 1;
      if (this.cursors.down.isDown || this.keys.S.isDown) vy += 1;
    }

    if (vx !== 0 || vy !== 0) {
      this.path = [];
      if (this.exploringCamera && !this.isDraggingCamera) this.resumeFollow();
    } else if (this.path.length > 0) {
      const next = this.path[0]!;
      const dx = next.x - this.pos.x;
      const dy = next.y - this.pos.y;
      if (Math.hypot(dx, dy) < 3) {
        this.path.shift();
      } else {
        vx = dx;
        vy = dy;
      }
    }

    let moved = false;
    if (vx !== 0 || vy !== 0) {
      const len = Math.hypot(vx, vy);
      const before = this.pos;
      const candidate = moveWithSlide(
        officeMap,
        this.pos,
        (vx / len) * PLAYER_SPEED * dt,
        (vy / len) * PLAYER_SPEED * dt,
      );
      const selfPlayer = this.room.state.players.get(this.room.sessionId);
      const destSlot = slotAt(this.resolvedSlots, candidate.x, candidate.y);
      const allowed =
        !selfPlayer ||
        (destSlot !== null && this.admittedSlots.has(destSlot.id)) ||
        canEnterSlot(destSlot, {
          isOwner: selfPlayer.isOwner,
          teamId: selfPlayer.teamId || null,
        });
      this.pos = allowed ? candidate : before;
      moved = this.pos.x !== before.x || this.pos.y !== before.y;
      if (!moved) this.path = [];
      this.dir = Math.abs(vx) > Math.abs(vy) ? (vx < 0 ? "left" : "right") : vy < 0 ? "up" : "down";
    }

    // Keep self name/avatar/status synced if edited inside the office
    const self = this.room.state.players.get(this.room.sessionId);
    if (self) {
      if (self.name && self.name !== this.me.label.text) this.me.label.setText(self.name);
      const nextAvatar = Math.max(0, Math.min(AVATAR_COUNT - 1, self.avatarId));
      if (nextAvatar !== this.me.avatarId) {
        this.me.avatarId = nextAvatar;
        this.show(this.me, this.dir, moved);
      }
      const nextStatus = ((self.status as Status) || "free") as Status;
      if (nextStatus !== this.me.status) {
        this.me.status = nextStatus;
        this.me.statusDot.setFillStyle(STATUS_COLORS[nextStatus]);
      }
    }

    this.placeFigure(this.me, this.pos.x, this.pos.y);
    if (moved !== this.me.moving || this.dir !== this.me.dir) {
      this.show(this.me, this.dir, moved);
    }
    this.sendMove(time, moved);
  }

  private updateProximityRing(deltaMs: number) {
    this.proximityRing.setPosition(this.pos.x, this.pos.y);
    const inOpen = areaAt(officeMap, this.pos.x, this.pos.y) === "open";
    let someoneNear = false;
    if (inOpen) {
      if (
        this.isDemo &&
        Math.hypot(DEMO_BOT.x - this.pos.x, DEMO_BOT.y - this.pos.y) <= DISCONNECT_RADIUS
      ) {
        someoneNear = true;
      }
      if (!someoneNear) {
        for (const [id, p] of this.room.state.players.entries()) {
          if (id === this.room.sessionId || p.areaId !== "open") continue;
          if (Math.hypot(p.x - this.pos.x, p.y - this.pos.y) <= DISCONNECT_RADIUS) {
            someoneNear = true;
            break;
          }
        }
      }
    }
    const targetAlpha = someoneNear ? 0.95 : 0;
    const step = Math.min(1, (deltaMs / 1000) * 5);
    this.ringAlpha += (targetAlpha - this.ringAlpha) * step;
    this.proximityRing.setAlpha(this.ringAlpha);
    this.proximityRing.setVisible(this.ringAlpha > 0.02);
  }

  private updateDoors() {
    for (const d of this.doors) {
      let shouldOpen = false;
      for (const p of this.room.state.players.values()) {
        if (Math.hypot(p.x - d.cx, p.y - d.cy) <= DOOR_OPEN_RADIUS) {
          shouldOpen = true;
          break;
        }
      }
      if (!shouldOpen && Math.hypot(this.pos.x - d.cx, this.pos.y - d.cy) <= DOOR_OPEN_RADIUS) {
        shouldOpen = true;
      }
      if (shouldOpen !== d.open) {
        d.open = shouldOpen;
        d.left.setFrame(tileId(shouldOpen ? "DOOR_OPEN_L" : "DOOR_CLOSED_L"));
        d.right.setFrame(tileId(shouldOpen ? "DOOR_OPEN_R" : "DOOR_CLOSED_R"));
      }
    }
  }

  /** At most MOVE_SEND_HZ per second, and only when something changed. */
  private sendMove(time: number, moving: boolean) {
    if (time - this.lastSentAt < 1000 / MOVE_SEND_HZ) return;
    const s = this.lastSent;
    const changed =
      s.x !== this.pos.x || s.y !== this.pos.y || s.moving !== moving || s.dir !== this.dir;
    if (!changed) return;
    this.room.send(MSG.move, {
      seq: this.seq++,
      epoch: this.epoch,
      x: this.pos.x,
      y: this.pos.y,
      direction: this.dir,
      moving,
    });
    this.lastSentAt = time;
    this.lastSent = { x: this.pos.x, y: this.pos.y, moving, dir: this.dir };
  }

  private updateOthers(deltaMs: number) {
    const players = this.room.state.players;
    const k = 1 - Math.exp(-(deltaMs / 1000) * REMOTE_CATCHUP);

    for (const [id, p] of players.entries()) {
      if (id === this.room.sessionId) continue;
      let f = this.others.get(id);
      const nextStatus = ((p.status as Status) || "free") as Status;
      if (!f) {
        f = this.makeFigure(p.name, p.avatarId, nextStatus);
        this.placeFigure(f, p.x, p.y);
        this.others.set(id, f);
      } else {
        if (p.name && p.name !== f.label.text) f.label.setText(p.name);
        const nextAvatar = Math.max(0, Math.min(AVATAR_COUNT - 1, p.avatarId));
        if (nextAvatar !== f.avatarId) f.avatarId = nextAvatar;
        if (nextStatus !== f.status) {
          f.status = nextStatus;
          f.statusDot.setFillStyle(STATUS_COLORS[nextStatus]);
        }
      }
      const cx = f.sprite.x;
      const cy = f.sprite.y + 10;
      const far = Math.hypot(p.x - cx, p.y - cy) > 160;
      const nx = far ? p.x : cx + (p.x - cx) * k;
      const ny = far ? p.y : cy + (p.y - cy) * k;
      this.placeFigure(f, nx, ny);
      const dir = (p.direction as Direction) || "down";
      const moving = p.moving || Math.hypot(p.x - nx, p.y - ny) > 1.5;
      if (dir !== f.dir || moving !== f.moving) this.show(f, dir, moving);
    }
    for (const [id, f] of this.others) {
      if (!players.has(id)) {
        f.sprite.destroy();
        f.label.destroy();
        f.statusDot.destroy();
        this.others.delete(id);
      }
    }
  }

  private updateHud(time: number) {
    if (time - this.lastHudAt < 200) return;
    this.lastHudAt = time;
    for (const s of this.resolvedSlots) {
      if (s.areaId === "open") continue;
      const label = this.privateLabels.get(s.areaId);
      if (!label) continue;
      let count = 0;
      for (const p of this.room.state.players.values()) {
        if (p.areaId === s.areaId) count += 1;
      }
      label.setText(`${s.name} · Closed (${count})`);
    }
    const self = this.room.state.players.get(this.room.sessionId);
    const matchedSlot = this.resolvedSlots.find(
      (s) =>
        this.pos.x >= s.x &&
        this.pos.x < s.x + s.width &&
        this.pos.y >= s.y &&
        this.pos.y < s.y + s.height,
    );
    this.bus.emit("hud", {
      x: Math.round(this.pos.x),
      y: Math.round(this.pos.y),
      zone: matchedSlot?.name ?? zoneNameAt(officeMap, this.pos.x, this.pos.y),
      areaId: self?.areaId ?? "open",
      people: this.room.state.players.size,
      zoom: Number(this.cameras.main.zoom.toFixed(2)),
      others: [...this.others.values()].map((f) => ({
        x: Math.round(f.sprite.x),
        y: Math.round(f.sprite.y + 10),
      })),
    });
  }
}
