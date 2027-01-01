import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  ASSETS,
  AVATAR_COUNT,
  AVATAR_FRAMES,
  CONNECT_RADIUS,
  DEMO_BOT,
  DISCONNECT_RADIUS,
  MOVE_SEND_HZ,
  MSG,
  OBJECT_SPECS,
  PET_FRAMES,
  PET_SPECIES_ORDER,
  PET_TILE_SIZE,
  PLAYER_SPEED,
  PROP_FRAMES,
  PROP_ROW,
  PROP_TILE_SIZE,
  TILE_SIZE,
  applyClosedSlotWalls,
  areaAt,
  canEnterSlot,
  compileFloorData,
  findPath,
  floorDataFromTemplate,
  getCatalogItem,
  getRoomPrefab,
  isBoxBlocked,
  moveWithSlide,
  nearestObject,
  nearestSeat,
  petRowForId,
  petSpeciesForId,
  resolveOfficeSlots,
  seatAt,
  slotAt,
  stampRoomPrefab,
  tilesV2,
  upsertTilePatch,
  zoneNameAt,
  type Direction,
  type FloorData,
  type FloorTheme,
  type LayoutConfig,
  type MapObjectDef,
  type MoveCorrection,
  type OfficeConfigPayload,
  type OfficeMap,
  type OfficeState,
  type PlacedObject,
  type PublicTeamInfo,
  type ResolvedSlot,
  type SeatDef,
  type Status,
  type TemplateId,
  type TiledMapJson,
  type Vec2,
} from "@nearspace/shared";
import type { GameBus, MapContextTarget } from "./events";
import {
  InteractableHighlight,
  type HighlightSpritePart,
  type HighlightTarget,
} from "./InteractableHighlight";
import { soundEngine } from "@/media/soundEffects";

export interface SceneData {
  room: Room<OfficeState>;
  bus: GameBus;
  isDemo?: boolean;
  officeName?: string;
  floorTheme?: FloorTheme;
  templateId?: TemplateId;
  teams?: PublicTeamInfo[];
  layoutConfig?: LayoutConfig;
  spotlightEnabled?: boolean;
  spotlightStrength?: number;
}

/** Rows of the avatar sheet, in order. */
const DIR_ROW: Record<Direction, number> = { down: 0, left: 1, right: 2, up: 3 };
const AVATAR_STATES = tilesV2.avatarStates as Record<string, number[]>;
const frameOf = (avatarId: number, dir: Direction, step: number) => {
  const safeAvatar = Math.max(0, Math.min(AVATAR_COUNT - 1, avatarId));
  return (safeAvatar * 4 + DIR_ROW[dir]) * AVATAR_FRAMES + step;
};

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

const EMOTE_EMOJI: Record<string, string> = {
  wave: "👋",
  clap: "👏",
  thumbs_up: "👍",
  heart: "❤️",
  raise_hand: "✋",
  dance: "💃",
};
const EMOTE_ANIMATION: Record<string, string> = {
  wave: "wave",
  clap: "clap",
  thumbs_up: "thumbs_up",
  heart: "heart",
  raise_hand: "raise_hand",
  dance: "dance",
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
  voiceRing: Phaser.GameObjects.Arc;
  emoteText: Phaser.GameObjects.Text;
  propText: Phaser.GameObjects.Text;
  avatarId: number;
  dir: Direction;
  moving: boolean;
  status: Status;
  posture: string;
  heldItem: string;
  emote: string;
  emoteSeq: number;
  lastActiveAt: number;
  voiceLevel: number;
}

interface DoorVisual {
  cx: number;
  cy: number;
  left: Phaser.GameObjects.Image;
  right: Phaser.GameObjects.Image;
  open: boolean;
}

function getTileLayer(mapJson: TiledMapJson, name: string): number[] | undefined {
  const layer = mapJson.layers.find((l) => l.type === "tilelayer" && l.name === name);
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
  private reducedMotion = false;
  private chairSpots = new Map<string, { dir: Direction; isDesk: boolean }>();
  private coffeeSpots = new Set<string>();
  private localPosture: "stand" | "sit" | "type" | "coffee" = "stand";
  private followingSessionId: string | null = null;
  private lastFollowPathAt = 0;

  private floorCanvasTex?: Phaser.Textures.CanvasTexture;
  private wallAndDoorSprites: Phaser.GameObjects.GameObject[] = [];
  private furnitureChairSprites: Phaser.GameObjects.GameObject[] = [];
  private editorActive = false;
  private editorDraft: FloorData | null = null;
  private editorTool:
    "select" | "place" | "paint_floor" | "draw_wall" | "erase_wall" | "place_prefab" = "select";
  private editorCatalogId: string | null = null;
  private editorRotation: Direction = "down";
  private editorColor = "default";
  private editorFloorBrushKey = "FLOOR_WARM_A";
  private editorWallBrushKind: "glass" | "solid" = "glass";
  private editorPrefabId: string | null = null;
  private editorPainting = false;
  private editorPaintMutated = false;
  private editorSelectedIds = new Set<string>();
  private editorDraggingIds: string[] = [];
  private editorDragAnchorTx = 0;
  private editorDragAnchorTy = 0;
  private editorGridGfx?: Phaser.GameObjects.Graphics;
  private editorDraftSprites: Phaser.GameObjects.GameObject[] = [];
  private editorGhostSprites: Phaser.GameObjects.GameObject[] = [];
  private editorGhostBox?: Phaser.GameObjects.Graphics;
  private editorHoverTile: { tx: number; ty: number } | null = null;
  private floorLayerData: number[] = [];
  private decorLayerData: number[] = [];
  private doors: DoorVisual[] = [];
  private dynamicDoors: DoorVisual[] = [];
  private dynamicWalls: Phaser.GameObjects.Image[] = [];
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
  private keyE!: Phaser.Input.Keyboard.Key;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private others = new Map<string, Figure>();
  private privateLabels = new Map<string, Phaser.GameObjects.Text>();
  private pendingSeatId: string | null = null;
  private pendingObjectAction: { objectId: string; action: string } | null = null;
  private hoveredSeat: SeatDef | null = null;
  private hoveredObject: MapObjectDef | null = null;
  private hoveredColor = 0x10b981;
  private wallsLayerData: number[] = [];
  private furnitureLayerData: number[] = [];
  private chairsLayerData: number[] = [];
  private interactableHighlight!: InteractableHighlight;
  private seatHoverTip!: Phaser.GameObjects.Text;
  private monitorGlows = new Map<string, Phaser.GameObjects.Rectangle>();
  private lampGlows = new Map<string, Phaser.GameObjects.Image>();
  private arcadeGlows: { img: Phaser.GameObjects.Image; phase: number }[] = [];
  private serverLeds: { rect: Phaser.GameObjects.Rectangle; phase: number }[] = [];
  private steamWisps: {
    dot: Phaser.GameObjects.Arc;
    ox: number;
    oy: number;
    phase: number;
  }[] = [];
  private speakerBubbles = new Map<string, Phaser.GameObjects.Text>();
  private tvSprites = new Map<string, Phaser.GameObjects.Sprite>();
  private speakerSprites = new Map<string, Phaser.GameObjects.Sprite>();
  private arcadeSprites = new Map<string, Phaser.GameObjects.Sprite>();
  private gongSprites = new Map<string, Phaser.GameObjects.Sprite>();
  private lastObjectSeq = new Map<string, number>();
  private plantSprites: { img: Phaser.GameObjects.Image; phase: number }[] = [];
  private lastSelfSeatId = "";
  private petSprites = new Map<string, Phaser.GameObjects.Sprite>();
  private petShadows = new Map<string, Phaser.GameObjects.Ellipse>();
  private petBubbles = new Map<string, Phaser.GameObjects.Text>();
  private petPos = new Map<string, Vec2>();
  private petFacing = new Map<string, "left" | "right">();
  private petHopPhase = new Map<string, number>();
  private spotlightTex?: Phaser.Textures.CanvasTexture;
  private spotlightImg?: Phaser.GameObjects.Image;
  private spotlightEnabled = true;
  private spotlightStrength = 0.42;
  private roomSpotlightBlend = 0;
  private lastRoomRect: { x: number; y: number; w: number; h: number } | null = null;
  private lastSpotlightKey = "";
  private lastSpotlightAt = 0;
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
    if (typeof data.spotlightEnabled === "boolean") {
      this.spotlightEnabled = data.spotlightEnabled;
    }
    if (typeof data.spotlightStrength === "number") {
      this.spotlightStrength = Math.max(0.15, Math.min(0.7, data.spotlightStrength));
    }
    this.baseZoom = this.templateId === "studio" ? 2.15 : 1.45;
  }

  preload() {
    this.load.spritesheet("tilesV2", ASSETS.tileset, {
      frameWidth: TILE_SIZE,
      frameHeight: TILE_SIZE,
    });
    this.load.spritesheet("avatarsV2", ASSETS.avatars, {
      frameWidth: TILE_SIZE,
      frameHeight: TILE_SIZE,
    });
    this.load.spritesheet("pets", ASSETS.pets, {
      frameWidth: PET_TILE_SIZE,
      frameHeight: PET_TILE_SIZE,
    });
    this.load.spritesheet("props", ASSETS.props, {
      frameWidth: PROP_TILE_SIZE,
      frameHeight: PROP_TILE_SIZE,
    });
  }

  private compiledFloorCache: {
    templateId: TemplateId;
    floorRef: LayoutConfig["floorData"];
    map: OfficeMap;
    tiledJson: TiledMapJson;
  } | null = null;

  private getCompiledFloor() {
    const floorRef = this.layoutConfig.floorData;
    if (
      this.compiledFloorCache &&
      this.compiledFloorCache.templateId === this.templateId &&
      this.compiledFloorCache.floorRef === floorRef
    ) {
      return this.compiledFloorCache;
    }
    const compiled = compileFloorData(floorRef ?? floorDataFromTemplate(this.templateId));
    this.compiledFloorCache = {
      templateId: this.templateId,
      floorRef,
      map: compiled.map,
      tiledJson: compiled.tiledJson,
    };
    return this.compiledFloorCache;
  }

  private activeMapCache: {
    baseMap: OfficeMap;
    slotsRef: ResolvedSlot[];
    map: OfficeMap;
  } | null = null;

  private activeMap(): OfficeMap {
    const baseMap = this.getCompiledFloor().map;
    if (
      this.activeMapCache &&
      this.activeMapCache.baseMap === baseMap &&
      this.activeMapCache.slotsRef === this.resolvedSlots
    ) {
      return this.activeMapCache.map;
    }
    const map = applyClosedSlotWalls(baseMap, this.resolvedSlots);
    this.activeMapCache = { baseMap, slotsRef: this.resolvedSlots, map };
    return map;
  }

  private activeMapJson(): TiledMapJson {
    return this.getCompiledFloor().tiledJson;
  }

  private minFillZoom() {
    const map = this.activeMap();
    const zX = this.scale.width / map.widthPx;
    const zY = this.scale.height / map.heightPx;
    return Math.min(zX, zY);
  }

  private updateCameraBoundsForZoom(zoom: number) {
    const cam = this.cameras.main;
    const map = this.activeMap();
    const viewW = cam.width / zoom;
    const viewH = cam.height / zoom;
    // Generous overscroll padding on all 4 sides keeps the player centred even at office edges.
    const padX = viewW / 2;
    const padY = viewH / 2;
    cam.setBounds(-padX, -padY, map.widthPx + padX * 2, map.heightPx + padY * 2);
  }

  private applyZoom(immediate = false) {
    const minZ = this.minFillZoom();
    const base = Math.max(this.baseZoom, minZ);
    const minOffset = minZ - base;
    const maxOffset = 3.2 - base;
    this.userZoomOffset = Math.max(minOffset, Math.min(maxOffset, this.userZoomOffset));
    this.targetZoom = Math.max(minZ, Math.min(3.2, base + this.userZoomOffset));
    this.updateCameraBoundsForZoom(this.targetZoom);
    if (immediate) {
      this.cameras.main.setZoom(this.targetZoom);
    }
  }

  private clampScroll(sx: number, sy: number) {
    const cam = this.cameras.main;
    const halfW = cam.width / 2;
    const halfH = cam.height / 2;
    const map = this.activeMap();
    // Allow camera centre to reach all 4 edges of the office floor (matching overscroll bounds).
    const minX = -halfW;
    const maxX = map.widthPx - halfW;
    const minY = -halfH;
    const maxY = map.heightPx - halfH;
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
    const map = this.activeMap();
    const mapJson = this.activeMapJson();

    // 1 & 2. Bake static floor + decor into ONE contiguous CanvasTexture so there are
    // mathematically ZERO tile seams at any zoom level.
    this.floorLayerData = getTileLayer(mapJson, "floor") ?? [];
    this.decorLayerData = getTileLayer(mapJson, "decor") ?? [];
    if (this.textures.exists("baked-floor")) this.textures.remove("baked-floor");
    const created = this.textures.createCanvas("baked-floor", map.widthPx, map.heightPx);
    if (created) {
      this.floorCanvasTex = created;
      this.bakeFloorAndDecor(this.currentTheme);
      this.add.image(0, 0, "baked-floor").setOrigin(0, 0).setDepth(0);
    }

    // 3. Y-depth sorted blocking layers: walls, doors, furniture & chairs (live-rebuildable on publish)
    this.rebuildWallsAndDoors();
    this.rebuildFurnitureAndChairs();

    this.reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // 6. Crisp, unclipped zone & room signs (live-updatable when owner edits teams or slots)
    this.renderSlotSigns();

    // 6b. Unified interactable highlight (silhouette / multi-tile / sub-rect) & tooltip
    this.interactableHighlight = new InteractableHighlight(this);
    this.interactableHighlight.setReducedMotion(this.reducedMotion);
    this.seatHoverTip = this.add
      .text(0, 0, "Take seat", {
        fontFamily: "system-ui, sans-serif",
        fontSize: "10px",
        fontStyle: "bold",
        color: "#ffffff",
        backgroundColor: "#18181bee",
        padding: { x: 6, y: 3 },
        resolution: 2,
      })
      .setOrigin(0.5, 1)
      .setVisible(false)
      .setDepth(2200);

    // 6c. Visual-only smooth spotlight overlay (1/2-scale canvas for crisp defined edges, depth 1350:
    // above walls/furniture, below signs, hover tips, player names, emotes, and knock alerts).
    if (this.textures.exists("spotlight-overlay")) this.textures.remove("spotlight-overlay");
    const spotW = Math.ceil(map.widthPx / 2);
    const spotH = Math.ceil(map.heightPx / 2);
    const spotTex = this.textures.createCanvas("spotlight-overlay", spotW, spotH);
    if (spotTex) {
      this.spotlightTex = spotTex;
      this.spotlightImg = this.add
        .image(0, 0, "spotlight-overlay")
        .setOrigin(0, 0)
        .setScale(2)
        .setDepth(1350)
        .setVisible(this.spotlightEnabled);
    }

    // 6d. Interactive office objects: warm lamp pools + pixel-art Office Pet (Mochi the cat)
    this.initObjectVisuals();

    // 7. Register every named avatar state for all 14 characters and four directions.
    for (let a = 0; a < AVATAR_COUNT; a++) {
      for (const dir of Object.keys(DIR_ROW) as Direction[]) {
        for (const [state, steps] of Object.entries(AVATAR_STATES)) {
          const frameRate =
            state === "idle" ? 1.8 : state === "walk" ? 4 : state === "talk" ? 5 : 6;
          this.anims.create({
            key: `${state}-${a}-${dir}`,
            frames: steps.map((s) => ({ key: "avatarsV2", frame: frameOf(a, dir, s) })),
            frameRate,
            repeat: -1,
          });
        }
      }
    }

    // 7b. Register animated states for all 8 office pet species (12 frames each in 48×48 sheet)
    PET_SPECIES_ORDER.forEach((species, row) => {
      const base = row * PET_FRAMES;
      const defs: [string, number[], number][] = [
        [`pet-${species}-idle`, [base + 0, base + 1], 1.6],
        [`pet-${species}-walk-right`, [base + 2, base + 3], 6],
        [`pet-${species}-walk-left`, [base + 4, base + 5], 6],
        [`pet-${species}-sleep`, [base + 6, base + 7], 1.4],
        [`pet-${species}-happy`, [base + 8, base + 9], 5],
        [`pet-${species}-play`, [base + 10, base + 11], 4],
      ];
      for (const [key, frames, frameRate] of defs) {
        if (!this.anims.exists(key)) {
          this.anims.create({
            key,
            frames: frames.map((frame) => ({ key: "pets", frame })),
            frameRate,
            repeat: -1,
          });
        }
      }
    });

    // 7c. Register 4-frame animations for interactive props (TV, Speaker, Arcade, Gong)
    for (const [propKey, row, frameRate] of [
      ["tv", PROP_ROW.tv, 2.2],
      ["speaker", PROP_ROW.speaker, 4],
      ["arcade", PROP_ROW.arcade, 3],
      ["gong", PROP_ROW.gong, 6],
    ] as const) {
      const key = `prop-${propKey}`;
      if (!this.anims.exists(key)) {
        const base = row * PROP_FRAMES;
        this.anims.create({
          key,
          frames: [0, 1, 2, 3].map((f) => ({ key: "props", frame: base + f })),
          frameRate,
          repeat: propKey === "gong" ? 2 : -1,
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
    this.pos = { x: self?.x ?? map.spawn.x, y: self?.y ?? map.spawn.y };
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

    // 10. Camera follows avatar smoothly, with overscroll padding so the avatar stays centred at edges
    this.baseZoom =
      this.templateId === "studio" ? 2.15 : this.templateId === "campus" ? 1.35 : 1.45;
    this.updateCameraBoundsForZoom(this.baseZoom);
    this.cameras.main.centerOn(this.pos.x, this.pos.y);
    this.cameras.main.startFollow(this.me.sprite, true, 0.14, 0.14);
    this.cameras.main.setBackgroundColor(THEME_BG[this.currentTheme]);
    this.cameras.main.roundPixels = true;

    // Subtle drop shadow framing the office floor inside the surrounding whitespace
    const floorShadow = this.add.graphics().setDepth(-1);
    floorShadow.fillStyle(0x0f172a, 0.14);
    floorShadow.fillRoundedRect(-4, 6, map.widthPx + 8, map.heightPx + 8, 8);
    floorShadow.lineStyle(2, 0x0f172a, 0.18);
    floorShadow.strokeRect(0, 0, map.widthPx, map.heightPx);
    this.applyZoom(true);
    this.scale.on("resize", () => this.applyZoom(true));

    const kb = this.input.keyboard;
    if (!kb) throw new Error("keyboard input unavailable");
    kb.disableGlobalCapture();
    this.cursors = kb.createCursorKeys();
    this.keys = kb.addKeys("W,A,S,D", false) as typeof this.keys;
    this.keyE = kb.addKey(Phaser.Input.Keyboard.KeyCodes.E, false);
    kb.removeCapture([
      Phaser.Input.Keyboard.KeyCodes.W,
      Phaser.Input.Keyboard.KeyCodes.A,
      Phaser.Input.Keyboard.KeyCodes.S,
      Phaser.Input.Keyboard.KeyCodes.D,
      Phaser.Input.Keyboard.KeyCodes.E,
      Phaser.Input.Keyboard.KeyCodes.UP,
      Phaser.Input.Keyboard.KeyCodes.DOWN,
      Phaser.Input.Keyboard.KeyCodes.LEFT,
      Phaser.Input.Keyboard.KeyCodes.RIGHT,
      Phaser.Input.Keyboard.KeyCodes.SPACE,
    ]);

    // Disable default browser context menu on the map canvas so our custom menu opens cleanly.
    this.input.mouse?.disableContextMenu();

    // Left-click hold + drag pans/explores the map with smooth inertia, then glides back to avatar.
    // Quick left-click without dragging still triggers click-to-move.
    // Right-click opens the custom map context menu.
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (pointer.event && pointer.event.target !== this.game.canvas) return;
      // Clicking directly on the map canvas releases focus from any sidebar/chat input
      // so WASD and arrow keys immediately resume controlling the avatar.
      if (this.isTypingInInput() && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      if (this.editorActive && pointer.leftButtonDown()) {
        const tx = Math.floor(pointer.worldX / TILE_SIZE);
        const ty = Math.floor(pointer.worldY / TILE_SIZE);
        if (
          (this.editorTool === "paint_floor" ||
            this.editorTool === "draw_wall" ||
            this.editorTool === "erase_wall") &&
          this.editorDraft
        ) {
          this.editorPainting = true;
          this.editorPaintMutated = false;
          this.applyBrushAt(tx, ty);
          return;
        }
        if (this.editorTool === "place_prefab" && this.editorPrefabId && this.editorDraft) {
          if (this.isPrefabValid(this.editorPrefabId, tx, ty)) {
            const nextDraft = stampRoomPrefab(this.editorDraft, this.editorPrefabId, tx, ty);
            this.editorDraft = nextDraft;
            this.renderEditorDraft();
            this.bus.emit("floorEditorDraftChange", {
              draft: nextDraft,
              selectedIds: [],
              mutated: true,
            });
          }
          return;
        }
        if (this.editorTool === "place" && this.editorCatalogId && this.editorDraft) {
          if (this.isPlacementValid(this.editorCatalogId, tx, ty)) {
            const newObj: PlacedObject = {
              id: `ed_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              catalogId: this.editorCatalogId,
              tx,
              ty,
              rotation: this.editorRotation,
              color: this.editorColor,
            };
            const nextDraft: FloorData = {
              ...this.editorDraft,
              placedObjects: [...this.editorDraft.placedObjects, newObj],
            };
            this.editorDraft = nextDraft;
            this.editorSelectedIds = new Set([newObj.id]);
            this.renderEditorDraft();
            this.bus.emit("floorEditorDraftChange", {
              draft: nextDraft,
              selectedIds: [newObj.id],
              mutated: true,
            });
          }
          return;
        }
        if (this.editorTool === "select" && this.editorDraft) {
          const hit = this.hitTestDraftObject(tx, ty);
          if (hit) {
            const shift = Boolean((pointer.event as MouseEvent | undefined)?.shiftKey);
            if (shift) {
              const nextSel = new Set(this.editorSelectedIds);
              if (nextSel.has(hit.id)) nextSel.delete(hit.id);
              else nextSel.add(hit.id);
              this.editorSelectedIds = nextSel;
              this.renderEditorDraft();
              this.bus.emit("floorEditorDraftChange", {
                draft: this.editorDraft,
                selectedIds: [...nextSel],
                mutated: false,
              });
              return;
            }
            if (!this.editorSelectedIds.has(hit.id)) {
              this.editorSelectedIds = new Set([hit.id]);
            }
            this.editorDraggingIds = [...this.editorSelectedIds];
            this.editorDragAnchorTx = tx;
            this.editorDragAnchorTy = ty;
            this.renderEditorDraft();
            this.updateEditorGroupGhost(0, 0);
            this.bus.emit("floorEditorDraftChange", {
              draft: this.editorDraft,
              selectedIds: [...this.editorSelectedIds],
              mutated: false,
            });
            return;
          }
        }
      }
      if (pointer.rightButtonDown()) {
        this.handleRightClick(pointer);
        return;
      }
      if (!pointer.leftButtonDown()) return;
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
      if (this.editorActive) {
        const tx = Math.floor(pointer.worldX / TILE_SIZE);
        const ty = Math.floor(pointer.worldY / TILE_SIZE);
        this.editorHoverTile = { tx, ty };
        if (this.editorPainting && pointer.leftButtonDown()) {
          this.applyBrushAt(tx, ty);
          return;
        }
        if (this.editorDraggingIds.length > 0 && pointer.leftButtonDown()) {
          this.updateEditorGroupGhost(tx - this.editorDragAnchorTx, ty - this.editorDragAnchorTy);
          return;
        }
        if (this.editorTool === "place" && this.editorCatalogId) {
          this.updateEditorGhost(tx, ty);
        } else if (this.editorTool === "place_prefab" && this.editorPrefabId) {
          this.updatePrefabGhost(tx, ty);
        } else if (
          this.editorTool === "paint_floor" ||
          this.editorTool === "draw_wall" ||
          this.editorTool === "erase_wall"
        ) {
          this.updateBrushGhost(tx, ty);
        }
      }
      if (!this.isPointerDown) {
        if (!this.editorActive) this.updateSeatHover(pointer);
        return;
      }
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
      if (this.editorActive && this.editorPainting) {
        this.editorPainting = false;
        if (this.editorPaintMutated && this.editorDraft) {
          this.editorPaintMutated = false;
          this.bus.emit("floorEditorDraftChange", {
            draft: this.editorDraft,
            selectedIds: [...this.editorSelectedIds],
            mutated: true,
          });
        }
        return;
      }
      if (this.editorActive && this.editorDraggingIds.length > 0 && this.editorDraft) {
        const dragIds = new Set(this.editorDraggingIds);
        this.editorDraggingIds = [];
        const dtx = Math.floor(pointer.worldX / TILE_SIZE) - this.editorDragAnchorTx;
        const dty = Math.floor(pointer.worldY / TILE_SIZE) - this.editorDragAnchorTy;
        if (dtx !== 0 || dty !== 0) {
          const draggedObjs = this.editorDraft.placedObjects.filter((o) => dragIds.has(o.id));
          const allValid = draggedObjs.every((o) =>
            this.isPlacementValid(o.catalogId, o.tx + dtx, o.ty + dty, dragIds),
          );
          if (allValid) {
            const nextDraft: FloorData = {
              ...this.editorDraft,
              placedObjects: this.editorDraft.placedObjects.map((o) =>
                dragIds.has(o.id) ? { ...o, tx: o.tx + dtx, ty: o.ty + dty } : o,
              ),
            };
            this.editorDraft = nextDraft;
            this.bus.emit("floorEditorDraftChange", {
              draft: nextDraft,
              selectedIds: [...this.editorSelectedIds],
              mutated: true,
            });
          }
        }
        this.clearEditorGhost();
        this.renderEditorDraft();
        return;
      }
      if (!this.isPointerDown) return;
      this.isPointerDown = false;
      if (pointer.event && pointer.event.target !== this.game.canvas) return;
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
        if (this.editorActive) {
          if (this.editorTool === "select" && this.editorDraft) {
            this.editorSelectedIds.clear();
            this.renderEditorDraft();
            this.bus.emit("floorEditorDraftChange", {
              draft: this.editorDraft,
              selectedIds: [],
              mutated: false,
            });
          }
          return;
        }
        const destSlot = slotAt(this.resolvedSlots, pointer.worldX, pointer.worldY);
        if (this.manageMode) {
          if (destSlot) {
            this.bus.emit("slotClicked", { slotId: destSlot.id });
          }
          return;
        }
        // Check if user clicked another person's avatar for social actions.
        for (const [sid, p] of this.room.state.players.entries()) {
          if (sid === this.room.sessionId) continue;
          if (Math.hypot(pointer.worldX - p.x, pointer.worldY - (p.y - 8)) <= 22) {
            this.bus.emit("personClicked", {
              sessionId: sid,
              name: p.name,
              x: p.x,
              y: p.y,
              areaId: p.areaId,
              status: p.status,
            });
            return;
          }
        }
        if (this.followingSessionId) {
          this.followingSessionId = null;
          this.bus.emit("followStopped", { reason: "manual" });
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
        // Check if user clicked an interactive object (coffee, whiteboard, lamp, pet, etc.)
        const clickedObj = this.findObjectUnderPoint(pointer.worldX, pointer.worldY);
        if (clickedObj) {
          this.resumeFollow();
          const defaultAction = OBJECT_SPECS[clickedObj.kind].actions[0]?.id ?? "use";
          this.walkToAndInteractObject(clickedObj, defaultAction);
          return;
        }
        // Check if user clicked a seat -> walk to its approach tile and claim it atomically.
        const clickedSeat = seatAt(this.activeMap(), pointer.worldX, pointer.worldY, 13);
        if (clickedSeat) {
          this.resumeFollow();
          if (selfPlayer?.seatId === clickedSeat.id) {
            this.room.send(MSG.seatLeave, {});
            return;
          }
          this.walkToAndClaimSeat(clickedSeat);
          return;
        }
        this.pendingSeatId = null;
        this.pendingObjectAction = null;
        this.resumeFollow();
        this.path = findPath(this.activeMap(), this.pos, { x: pointer.worldX, y: pointer.worldY });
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
      this.bakeFloorAndDecor(theme);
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
      const nextPath = findPath(this.activeMap(), this.pos, target);
      if (nextPath.length > 0) {
        this.resumeFollow();
        this.path = nextPath;
      }
    });

    const offConfig = this.bus.on("officeConfig", (cfg: OfficeConfigPayload) => {
      const prevFloor = this.layoutConfig.floorData;
      this.templateId = cfg.templateId;
      this.teams = cfg.teams;
      this.layoutConfig = cfg.layoutConfig;
      this.compiledFloorCache = null;
      this.activeMapCache = null;
      this.resolvedSlots = resolveOfficeSlots(this.templateId, this.layoutConfig, this.teams);
      if (prevFloor !== cfg.layoutConfig.floorData) {
        const nextJson = this.activeMapJson();
        this.floorLayerData = getTileLayer(nextJson, "floor") ?? [];
        this.decorLayerData = getTileLayer(nextJson, "decor") ?? [];
        this.bakeFloorAndDecor(this.currentTheme);
        this.rebuildWallsAndDoors();
        this.rebuildFurnitureAndChairs();
      }
      this.renderSlotSigns();
    });

    const offFloorEditor = this.bus.on("setFloorEditor", (state) => {
      this.editorActive = state.active;
      this.editorDraft = state.draft;
      this.editorTool = state.tool;
      this.editorCatalogId = state.catalogId;
      this.editorRotation = state.rotation;
      this.editorColor = state.color;
      this.editorFloorBrushKey = state.floorBrushKey ?? "FLOOR_WARM_A";
      this.editorWallBrushKind = state.wallBrushKind ?? "glass";
      this.editorPrefabId = state.prefabId ?? null;
      this.editorSelectedIds = new Set(state.selectedIds);
      if (!state.active) {
        this.editorDraggingIds = [];
        this.editorPainting = false;
        this.clearEditorGrid();
        this.clearEditorDraft();
        this.clearEditorGhost();
      } else {
        this.renderEditorGrid();
        this.renderEditorDraft();
        if (state.tool === "place" && state.catalogId && this.editorHoverTile) {
          this.updateEditorGhost(this.editorHoverTile.tx, this.editorHoverTile.ty);
        } else if (state.tool === "place_prefab" && state.prefabId && this.editorHoverTile) {
          this.updatePrefabGhost(this.editorHoverTile.tx, this.editorHoverTile.ty);
        } else if (
          (state.tool === "paint_floor" ||
            state.tool === "draw_wall" ||
            state.tool === "erase_wall") &&
          this.editorHoverTile
        ) {
          this.updateBrushGhost(this.editorHoverTile.tx, this.editorHoverTile.ty);
        } else {
          this.clearEditorGhost();
        }
      }
    });

    const offAdmit = this.bus.on("admitSlot", (slotId) => {
      this.admittedSlots.add(slotId);
    });

    const offManage = this.bus.on("setManageMode", (enabled) => {
      this.manageMode = enabled;
    });

    const offFollow = this.bus.on("followPerson", (sessionId) => {
      this.followingSessionId = sessionId;
      this.lastFollowPathAt = 0;
    });

    const offFindMe = this.bus.on("findMe", () => {
      this.resumeFollow();
      this.cameras.main.pan(this.pos.x, this.pos.y, this.reducedMotion ? 0 : 280, "Sine.easeOut");
      this.spawnRipple(this.pos.x, this.pos.y, 0x2f6fed);
    });

    const offSpotlight = this.bus.on("setSpotlight", ({ enabled, strength }) => {
      this.spotlightEnabled = enabled;
      this.spotlightStrength = Math.max(0.1, Math.min(0.75, strength));
      this.lastSpotlightKey = "";
      if (this.spotlightImg) this.spotlightImg.setVisible(enabled);
    });

    const offClaimSeat = this.bus.on("claimSeat", (seatId) => {
      const seat = this.activeMap().seats.find((s) => s.id === seatId);
      if (seat) {
        this.resumeFollow();
        this.walkToAndClaimSeat(seat);
      }
    });

    const offLeaveSeat = this.bus.on("leaveSeat", () => {
      this.pendingSeatId = null;
      this.room.send(MSG.seatLeave, {});
    });

    const offInteractObj = this.bus.on("interactObject", ({ objectId, action }) => {
      const def = this.activeMap().objects.find((o) => o.id === objectId);
      if (def) {
        this.resumeFollow();
        this.walkToAndInteractObject(def, action);
      }
    });

    const offSfxMuted = this.bus.on("setSfxMuted", (muted) => {
      soundEngine.setMuted(muted);
    });

    const offHideSelf = this.bus.on("setHideSelfSprite", (hidden) => {
      if (this.me) {
        this.me.sprite.setVisible(!hidden);
      }
    });

    // Subtle welcome confetti on entering the office
    this.time.delayedCall(350, () => {
      if (!this.reducedMotion) this.spawnConfetti(this.pos.x, this.pos.y - 12, 16);
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.recenterTimer?.remove(false);
      this.recenterTimer = undefined;
      soundEngine.destroy();
      offReconnect();
      offTheme();
      offZoom();
      offWalkTo();
      offConfig();
      offAdmit();
      offManage();
      offFollow();
      offFindMe();
      offSpotlight();
      offClaimSeat();
      offLeaveSeat();
      offInteractObj();
      offSfxMuted();
      offHideSelf();
      offFloorEditor();
    });
  }

  private rebuildWallsAndDoors() {
    if (!this.sys || this.sys.settings.status >= Phaser.Scenes.SHUTDOWN) return;
    for (const obj of this.wallAndDoorSprites) obj.destroy();
    this.wallAndDoorSprites = [];
    this.doors = [];

    const map = this.activeMap();
    const mapJson = this.activeMapJson();
    const W = map.tilesWide;
    const H = map.tilesHigh;
    const wallsData = getTileLayer(mapJson, "walls") ?? [];

    const shadowGfx = this.add.graphics().setDepth(2);
    shadowGfx.fillStyle(0x140f0a, 0.16);
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const gid = wallsData[ty * W + tx] ?? 0;
        if (gid === 0) continue;
        const img = this.add
          .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", gid - 1)
          .setDepth((ty + 1) * TILE_SIZE);
        this.wallAndDoorSprites.push(img);
        // 2.5D downward drop shadow underneath walls that sit above open floor
        if (ty + 1 < H && (wallsData[(ty + 1) * W + tx] ?? 0) === 0) {
          shadowGfx.fillRect(tx * TILE_SIZE, (ty + 1) * TILE_SIZE, TILE_SIZE, 5);
        }
      }
    }
    this.wallAndDoorSprites.push(shadowGfx);

    const doorClosedL = tileId("DOOR_CLOSED_L");
    const doorClosedR = tileId("DOOR_CLOSED_R");
    for (const d of map.doors) {
      const leftTx = Math.floor(d.x / TILE_SIZE);
      const rightTx = leftTx + 1;
      const ty = Math.floor(d.y / TILE_SIZE);
      const left = this.add
        .image(leftTx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", doorClosedL)
        .setDepth((ty + 1) * TILE_SIZE);
      const right = this.add
        .image(rightTx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", doorClosedR)
        .setDepth((ty + 1) * TILE_SIZE);
      this.wallAndDoorSprites.push(left, right);
      this.doors.push({
        cx: (leftTx + 1) * TILE_SIZE,
        cy: ty * TILE_SIZE + 16,
        left,
        right,
        open: false,
      });
    }
  }

  private rebuildFurnitureAndChairs() {
    if (!this.sys || this.sys.settings.status >= Phaser.Scenes.SHUTDOWN) return;
    for (const obj of this.furnitureChairSprites) obj.destroy();
    this.furnitureChairSprites = [];
    this.plantSprites = [];
    this.serverLeds = [];
    this.chairSpots.clear();
    this.coffeeSpots.clear();

    const map = this.activeMap();
    const mapJson = this.activeMapJson();
    const W = map.tilesWide;
    const H = map.tilesHigh;

    const furnitureData = getTileLayer(mapJson, "furniture") ?? [];
    this.furnitureLayerData = furnitureData;
    const serverRackGid = tileId("PROP_SERVER_RACK") + 1;
    const dividerSet = new Set([
      tileId("DIVIDER_BLUE") + 1,
      tileId("DIVIDER_SAGE") + 1,
      tileId("DIVIDER_RUST") + 1,
      tileId("DIVIDER_GOLD") + 1,
    ]);
    const sofaSet = new Set([
      tileId("SOFA_RUST_L") + 1,
      tileId("SOFA_RUST_M") + 1,
      tileId("SOFA_RUST_R") + 1,
      tileId("SOFA_GREEN_L") + 1,
      tileId("SOFA_GREEN_M") + 1,
      tileId("SOFA_GREEN_R") + 1,
    ]);
    const plantSet = new Set([tileId("PLANT_A") + 1, tileId("PLANT_B") + 1]);
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const gid = furnitureData[ty * W + tx] ?? 0;
        if (gid === 0) continue;
        const depth = sofaSet.has(gid)
          ? ty * TILE_SIZE + 14
          : dividerSet.has(gid)
            ? ty * TILE_SIZE + 22
            : (ty + 1) * TILE_SIZE;
        if (plantSet.has(gid)) {
          const img = this.add
            .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 29, "tilesV2", gid - 1)
            .setOrigin(0.5, 0.9)
            .setDepth(depth);
          this.plantSprites.push({ img, phase: (tx * 7 + ty * 13) * 0.4 });
          this.furnitureChairSprites.push(img);
        } else {
          const img = this.add
            .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", gid - 1)
            .setDepth(depth);
          this.furnitureChairSprites.push(img);
        }
        if (gid === serverRackGid) {
          const ledColors = [0x34d399, 0x38bdf8, 0xfbbf24];
          for (let li = 0; li < 3; li++) {
            const led = this.add
              .rectangle(
                tx * TILE_SIZE + 12 + li * 4,
                ty * TILE_SIZE + 10 + li * 4,
                2,
                2,
                ledColors[li],
                0.85,
              )
              .setDepth(depth + 1);
            this.serverLeds.push({ rect: led, phase: tx * 1.3 + ty * 0.9 + li * 2.1 });
            this.furnitureChairSprites.push(led);
          }
        }
      }
    }

    const chairsData = getTileLayer(mapJson, "chairs") ?? [];
    this.chairsLayerData = chairsData;
    const chairMap = new Map<number, { dir: Direction; isDesk: boolean }>([
      [tileId("CHAIR_MOD_U") + 1, { dir: "up", isDesk: true }],
      [tileId("CHAIR_MOD_D") + 1, { dir: "down", isDesk: true }],
      [tileId("CHAIR_MOD_L") + 1, { dir: "left", isDesk: true }],
      [tileId("CHAIR_MOD_R") + 1, { dir: "right", isDesk: true }],
      [tileId("CHAIR_WOOD_U") + 1, { dir: "up", isDesk: false }],
      [tileId("CHAIR_WOOD_D") + 1, { dir: "down", isDesk: false }],
      [tileId("CHAIR_WOOD_L") + 1, { dir: "left", isDesk: false }],
      [tileId("CHAIR_WOOD_R") + 1, { dir: "right", isDesk: false }],
    ]);
    const upBackrestGids = new Set([tileId("CHAIR_MOD_U") + 1, tileId("CHAIR_WOOD_U") + 1]);
    const sideArmrestGids = new Set([tileId("CHAIR_WOOD_L") + 1, tileId("CHAIR_WOOD_R") + 1]);
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const gid = chairsData[ty * W + tx] ?? 0;
        if (gid === 0) continue;
        const chairInfo = chairMap.get(gid);
        if (chairInfo) this.chairSpots.set(`${tx},${ty}`, chairInfo);
        this.furnitureChairSprites.push(
          this.add
            .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", gid - 1)
            .setDepth(ty * TILE_SIZE + 14),
        );
        if (upBackrestGids.has(gid)) {
          this.furnitureChairSprites.push(
            this.add
              .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", gid - 1)
              .setCrop(0, 12, TILE_SIZE, TILE_SIZE - 12)
              .setDepth(ty * TILE_SIZE + 18),
          );
        } else if (sideArmrestGids.has(gid)) {
          this.furnitureChairSprites.push(
            this.add
              .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", gid - 1)
              .setCrop(0, 17, TILE_SIZE, TILE_SIZE - 17)
              .setDepth(ty * TILE_SIZE + 18),
          );
        }
      }
    }

    const coffeeGid = tileId("COUNTER_COFFEE") + 1;
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        if (furnitureData[ty * W + tx] === coffeeGid) {
          this.coffeeSpots.add(`${tx},${ty + 1}`);
        }
      }
    }
  }

  private hitTestDraftObject(tx: number, ty: number): PlacedObject | null {
    if (!this.editorDraft) return null;
    for (let i = this.editorDraft.placedObjects.length - 1; i >= 0; i--) {
      const obj = this.editorDraft.placedObjects[i]!;
      const item = getCatalogItem(obj.catalogId);
      if (!item) continue;
      if (
        tx >= obj.tx &&
        tx < obj.tx + item.widthTiles &&
        ty >= obj.ty &&
        ty < obj.ty + item.heightTiles
      ) {
        return obj;
      }
    }
    return null;
  }

  private isPlacementValid(
    catalogId: string,
    tx: number,
    ty: number,
    ignoreObjIds?: Set<string>,
  ): boolean {
    const item = getCatalogItem(catalogId);
    if (!item) return false;
    const baseCompiled = compileFloorData(floorDataFromTemplate(this.templateId));
    const map = baseCompiled.map;
    const spawnTx = Math.floor(map.spawn.x / TILE_SIZE);
    const spawnTy = Math.floor(map.spawn.y / TILE_SIZE);

    for (let dy = 0; dy < item.heightTiles; dy++) {
      for (let dx = 0; dx < item.widthTiles; dx++) {
        const cx = tx + dx;
        const cy = ty + dy;
        if (cx < 1 || cy < 1 || cx >= map.tilesWide - 1 || cy >= map.tilesHigh - 1) return false;
        if (item.collides && cx === spawnTx && cy === spawnTy) return false;
        if (item.collides && map.blocked[cy * map.tilesWide + cx] === 1) return false;
      }
    }
    if (this.editorDraft) {
      for (const other of this.editorDraft.placedObjects) {
        if (ignoreObjIds?.has(other.id)) continue;
        const oItem = getCatalogItem(other.catalogId);
        if (!oItem) continue;
        const overlapX = tx < other.tx + oItem.widthTiles && tx + item.widthTiles > other.tx;
        const overlapY = ty < other.ty + oItem.heightTiles && ty + item.heightTiles > other.ty;
        if (overlapX && overlapY) return false;
      }
    }
    return true;
  }

  private clearEditorGrid() {
    this.editorGridGfx?.destroy();
    this.editorGridGfx = undefined;
  }

  private renderEditorGrid() {
    this.clearEditorGrid();
    const map = this.activeMap();
    const g = this.add.graphics().setDepth(1400);
    g.lineStyle(1, 0x2563eb, 0.18);
    for (let x = 0; x <= map.widthPx; x += TILE_SIZE) {
      g.lineBetween(x, 0, x, map.heightPx);
    }
    for (let y = 0; y <= map.heightPx; y += TILE_SIZE) {
      g.lineBetween(0, y, map.widthPx, y);
    }
    this.editorGridGfx = g;
  }

  private clearEditorDraft() {
    for (const o of this.editorDraftSprites) o.destroy();
    this.editorDraftSprites = [];
  }

  private renderEditorDraft() {
    this.clearEditorDraft();
    if (!this.editorActive || !this.editorDraft) return;

    // 1. Draft tile patches (painted floor tiles, drawn walls, erased wall markers)
    for (const patch of this.editorDraft.tilePatches) {
      if (patch.layer === "floor" && patch.gid > 0) {
        const img = this.add
          .image(patch.tx * TILE_SIZE + 16, patch.ty * TILE_SIZE + 16, "tilesV2", patch.gid - 1)
          .setAlpha(0.95)
          .setDepth(1404);
        this.editorDraftSprites.push(img);
      } else if (patch.layer === "walls") {
        if (patch.gid > 0) {
          const img = this.add
            .image(patch.tx * TILE_SIZE + 16, patch.ty * TILE_SIZE + 16, "tilesV2", patch.gid - 1)
            .setAlpha(0.92)
            .setDepth(1406);
          this.editorDraftSprites.push(img);
        } else {
          // Visual indicator for erased wall
          const g = this.add.graphics().setDepth(1406);
          g.fillStyle(0xdc2626, 0.14);
          g.lineStyle(1.5, 0xdc2626, 0.65);
          const x = patch.tx * TILE_SIZE + 3;
          const y = patch.ty * TILE_SIZE + 3;
          const s = TILE_SIZE - 6;
          g.fillRect(x, y, s, s);
          g.lineBetween(x, y, x + s, y + s);
          g.lineBetween(x + s, y, x, y + s);
          this.editorDraftSprites.push(g);
        }
      }
    }

    // 2. Draft added rooms (prefabs)
    for (const room of this.editorDraft.addedRooms) {
      const colorNum = parseInt((room.accent || "#2563eb").replace("#", ""), 16);
      const g = this.add.graphics().setDepth(1408);
      g.lineStyle(2, colorNum, 0.85);
      g.fillStyle(colorNum, 0.08);
      g.fillRect(room.x, room.y, room.width, room.height);
      g.strokeRect(room.x, room.y, room.width, room.height);
      this.editorDraftSprites.push(g);

      const label = this.add
        .text(
          room.x + room.width / 2,
          room.y + room.height + 6,
          room.isPrivate ? `● ${room.name} · Private` : room.name,
          {
            fontFamily: "system-ui, sans-serif",
            fontSize: "9.5px",
            fontStyle: "bold",
            color: "#ffffff",
            backgroundColor: "#0f172ad9",
            padding: { x: 6, y: 2 },
            resolution: 2,
          },
        )
        .setOrigin(0.5, 0)
        .setDepth(1425);
      this.editorDraftSprites.push(label);
    }

    // 3. Draft placed objects
    const draggingSet = new Set(this.editorDraggingIds);
    for (const placed of this.editorDraft.placedObjects) {
      if (draggingSet.has(placed.id)) continue;
      const item = getCatalogItem(placed.catalogId);
      if (!item) continue;
      const keys = item.tileKeys(placed.rotation, placed.color);
      if (item.layer === "object" && item.interaction) {
        const row = (PROP_ROW as Record<string, number>)[item.interaction.kind];
        if (row !== undefined) {
          const img = this.add
            .image(
              placed.tx * TILE_SIZE + 16,
              placed.ty * TILE_SIZE + 16,
              "props",
              row * PROP_FRAMES,
            )
            .setDepth(1410);
          this.editorDraftSprites.push(img);
        }
      } else {
        for (let dy = 0; dy < item.heightTiles; dy++) {
          for (let dx = 0; dx < item.widthTiles; dx++) {
            const k = keys[dy * item.widthTiles + dx];
            if (!k) continue;
            const img = this.add
              .image(
                (placed.tx + dx) * TILE_SIZE + 16,
                (placed.ty + dy) * TILE_SIZE + 16,
                "tilesV2",
                tileId(k),
              )
              .setDepth(1410);
            this.editorDraftSprites.push(img);
          }
        }
      }
      if (this.editorSelectedIds.has(placed.id)) {
        const box = this.add.graphics().setDepth(1420);
        box.lineStyle(2, 0x2563eb, 0.95);
        box.fillStyle(0x2563eb, 0.12);
        box.fillRect(
          placed.tx * TILE_SIZE + 1,
          placed.ty * TILE_SIZE + 1,
          item.widthTiles * TILE_SIZE - 2,
          item.heightTiles * TILE_SIZE - 2,
        );
        box.strokeRect(
          placed.tx * TILE_SIZE + 1,
          placed.ty * TILE_SIZE + 1,
          item.widthTiles * TILE_SIZE - 2,
          item.heightTiles * TILE_SIZE - 2,
        );
        this.editorDraftSprites.push(box);
      }
    }
  }

  private clearEditorGhost() {
    for (const s of this.editorGhostSprites) s.destroy();
    this.editorGhostSprites = [];
    this.editorGhostBox?.destroy();
    this.editorGhostBox = undefined;
  }

  private updateEditorGroupGhost(dtx: number, dty: number) {
    this.clearEditorGhost();
    if (!this.editorDraft || this.editorDraggingIds.length === 0) return;
    const dragSet = new Set(this.editorDraggingIds);
    const objs = this.editorDraft.placedObjects.filter((o) => dragSet.has(o.id));
    const allValid = objs.every((o) =>
      this.isPlacementValid(o.catalogId, o.tx + dtx, o.ty + dty, dragSet),
    );
    const color = allValid ? 0x16a34a : 0xdc2626;
    const box = this.add.graphics().setDepth(1435);
    box.lineStyle(2, color, 0.95);
    box.fillStyle(color, 0.18);

    for (const o of objs) {
      const item = getCatalogItem(o.catalogId);
      if (!item) continue;
      const nx = o.tx + dtx;
      const ny = o.ty + dty;
      const keys = item.tileKeys(o.rotation, o.color);
      if (item.layer === "object" && item.interaction) {
        const row = (PROP_ROW as Record<string, number>)[item.interaction.kind];
        if (row !== undefined) {
          this.editorGhostSprites.push(
            this.add
              .image(nx * TILE_SIZE + 16, ny * TILE_SIZE + 16, "props", row * PROP_FRAMES)
              .setAlpha(0.72)
              .setDepth(1430),
          );
        }
      } else {
        for (let dy = 0; dy < item.heightTiles; dy++) {
          for (let dx = 0; dx < item.widthTiles; dx++) {
            const k = keys[dy * item.widthTiles + dx];
            if (!k) continue;
            this.editorGhostSprites.push(
              this.add
                .image((nx + dx) * TILE_SIZE + 16, (ny + dy) * TILE_SIZE + 16, "tilesV2", tileId(k))
                .setAlpha(0.72)
                .setDepth(1430),
            );
          }
        }
      }
      box.fillRect(
        nx * TILE_SIZE + 1,
        ny * TILE_SIZE + 1,
        item.widthTiles * TILE_SIZE - 2,
        item.heightTiles * TILE_SIZE - 2,
      );
      box.strokeRect(
        nx * TILE_SIZE + 1,
        ny * TILE_SIZE + 1,
        item.widthTiles * TILE_SIZE - 2,
        item.heightTiles * TILE_SIZE - 2,
      );
    }
    this.editorGhostBox = box;
  }

  private updateEditorGhost(tx: number, ty: number) {
    this.clearEditorGhost();
    const catId = this.editorCatalogId;
    if (!catId) return;
    const item = getCatalogItem(catId);
    if (!item) return;

    const valid = this.isPlacementValid(catId, tx, ty);
    const keys = item.tileKeys(this.editorRotation, this.editorColor);
    if (item.layer === "object" && item.interaction) {
      const row = (PROP_ROW as Record<string, number>)[item.interaction.kind];
      if (row !== undefined) {
        this.editorGhostSprites.push(
          this.add
            .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "props", row * PROP_FRAMES)
            .setAlpha(0.72)
            .setDepth(1430),
        );
      }
    } else {
      for (let dy = 0; dy < item.heightTiles; dy++) {
        for (let dx = 0; dx < item.widthTiles; dx++) {
          const k = keys[dy * item.widthTiles + dx];
          if (!k) continue;
          const img = this.add
            .image((tx + dx) * TILE_SIZE + 16, (ty + dy) * TILE_SIZE + 16, "tilesV2", tileId(k))
            .setAlpha(0.72)
            .setDepth(1430);
          this.editorGhostSprites.push(img);
        }
      }
    }
    const color = valid ? 0x16a34a : 0xdc2626;
    const box = this.add.graphics().setDepth(1435);
    box.lineStyle(2, color, 0.95);
    box.fillStyle(color, 0.18);
    box.fillRect(
      tx * TILE_SIZE + 1,
      ty * TILE_SIZE + 1,
      item.widthTiles * TILE_SIZE - 2,
      item.heightTiles * TILE_SIZE - 2,
    );
    box.strokeRect(
      tx * TILE_SIZE + 1,
      ty * TILE_SIZE + 1,
      item.widthTiles * TILE_SIZE - 2,
      item.heightTiles * TILE_SIZE - 2,
    );
    this.editorGhostBox = box;
  }

  private isBrushTileValid(tx: number, ty: number): boolean {
    const map = this.activeMap();
    if (tx < 1 || ty < 1 || tx >= map.tilesWide - 1 || ty >= map.tilesHigh - 1) return false;
    if (this.editorTool === "draw_wall") {
      const spawnTx = Math.floor(map.spawn.x / TILE_SIZE);
      const spawnTy = Math.floor(map.spawn.y / TILE_SIZE);
      if (tx === spawnTx && ty === spawnTy) return false;
    }
    return true;
  }

  private applyBrushAt(tx: number, ty: number) {
    if (!this.editorDraft || !this.isBrushTileValid(tx, ty)) return;
    let nextPatch: { layer: "floor" | "walls"; tx: number; ty: number; gid: number } | null = null;
    if (this.editorTool === "paint_floor") {
      const gid = tileId(this.editorFloorBrushKey) + 1;
      nextPatch = { layer: "floor", tx, ty, gid };
    } else if (this.editorTool === "draw_wall") {
      const key = this.editorWallBrushKind === "glass" ? "GLASS_H" : "WALL_MID";
      nextPatch = { layer: "walls", tx, ty, gid: tileId(key) + 1 };
    } else if (this.editorTool === "erase_wall") {
      nextPatch = { layer: "walls", tx, ty, gid: 0 };
    }
    if (!nextPatch) return;
    const existing = this.editorDraft.tilePatches.find(
      (p) => p.layer === nextPatch!.layer && p.tx === tx && p.ty === ty,
    );
    if (existing && existing.gid === nextPatch.gid) return;
    const nextDraft: FloorData = {
      ...this.editorDraft,
      tilePatches: upsertTilePatch(this.editorDraft.tilePatches, nextPatch),
    };
    this.editorDraft = nextDraft;
    this.editorPaintMutated = true;
    this.renderEditorDraft();
  }

  private updateBrushGhost(tx: number, ty: number) {
    this.clearEditorGhost();
    const valid = this.isBrushTileValid(tx, ty);
    const color = !valid ? 0xdc2626 : this.editorTool === "erase_wall" ? 0xf59e0b : 0x16a34a;
    if (valid && this.editorTool === "paint_floor") {
      this.editorGhostSprites.push(
        this.add
          .image(
            tx * TILE_SIZE + 16,
            ty * TILE_SIZE + 16,
            "tilesV2",
            tileId(this.editorFloorBrushKey),
          )
          .setAlpha(0.75)
          .setDepth(1430),
      );
    } else if (valid && this.editorTool === "draw_wall") {
      const key = this.editorWallBrushKind === "glass" ? "GLASS_H" : "WALL_MID";
      this.editorGhostSprites.push(
        this.add
          .image(tx * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", tileId(key))
          .setAlpha(0.75)
          .setDepth(1430),
      );
    }
    const box = this.add.graphics().setDepth(1435);
    box.lineStyle(2, color, 0.95);
    box.fillStyle(color, 0.18);
    box.fillRect(tx * TILE_SIZE + 1, ty * TILE_SIZE + 1, TILE_SIZE - 2, TILE_SIZE - 2);
    box.strokeRect(tx * TILE_SIZE + 1, ty * TILE_SIZE + 1, TILE_SIZE - 2, TILE_SIZE - 2);
    this.editorGhostBox = box;
  }

  private isPrefabValid(prefabId: string, tx: number, ty: number): boolean {
    const spec = getRoomPrefab(prefabId);
    if (!spec) return false;
    const map = this.activeMap();
    if (
      tx < 1 ||
      ty < 1 ||
      tx + spec.widthTiles > map.tilesWide - 1 ||
      ty + spec.heightTiles > map.tilesHigh - 1
    ) {
      return false;
    }
    const spawnTx = Math.floor(map.spawn.x / TILE_SIZE);
    const spawnTy = Math.floor(map.spawn.y / TILE_SIZE);
    if (
      spawnTx >= tx &&
      spawnTx < tx + spec.widthTiles &&
      spawnTy >= ty &&
      spawnTy < ty + spec.heightTiles
    ) {
      return false;
    }
    return true;
  }

  private updatePrefabGhost(tx: number, ty: number) {
    this.clearEditorGhost();
    if (!this.editorPrefabId) return;
    const spec = getRoomPrefab(this.editorPrefabId);
    if (!spec) return;
    const valid = this.isPrefabValid(spec.id, tx, ty);
    const color = valid ? 0x16a34a : 0xdc2626;
    const box = this.add.graphics().setDepth(1435);
    box.lineStyle(2.5, color, 0.95);
    box.fillStyle(color, 0.16);
    box.fillRect(
      tx * TILE_SIZE + 1,
      ty * TILE_SIZE + 1,
      spec.widthTiles * TILE_SIZE - 2,
      spec.heightTiles * TILE_SIZE - 2,
    );
    box.strokeRect(
      tx * TILE_SIZE + 1,
      ty * TILE_SIZE + 1,
      spec.widthTiles * TILE_SIZE - 2,
      spec.heightTiles * TILE_SIZE - 2,
    );
    if (spec.hasWalls) {
      const doorOffsetX = Math.floor((spec.widthTiles - 2) / 2);
      const doorX = (tx + doorOffsetX) * TILE_SIZE;
      const doorY = (ty + spec.heightTiles - 1) * TILE_SIZE;
      box.fillStyle(0xffffff, 0.55);
      box.fillRect(doorX + 2, doorY + 4, TILE_SIZE * 2 - 4, TILE_SIZE - 8);
    }
    const label = this.add
      .text(
        (tx + spec.widthTiles / 2) * TILE_SIZE,
        (ty + spec.heightTiles / 2) * TILE_SIZE,
        spec.name,
        {
          fontFamily: "system-ui, sans-serif",
          fontSize: "10px",
          fontStyle: "bold",
          color: "#ffffff",
          backgroundColor: valid ? "#16a34ad9" : "#dc2626d9",
          padding: { x: 6, y: 3 },
          resolution: 2,
        },
      )
      .setOrigin(0.5, 0.5)
      .setDepth(1436);
    this.editorGhostSprites.push(label);
    this.editorGhostBox = box;
  }

  private bakeFloorAndDecor(theme: FloorTheme) {
    const tex = this.floorCanvasTex;
    if (!tex) return;
    const srcTex = this.textures.get("tilesV2");
    const srcImg = srcTex.getSourceImage() as HTMLImageElement | HTMLCanvasElement | undefined;
    if (!srcImg) return;
    const ctx = tex.getContext();
    const map = this.activeMap();
    const W = map.tilesWide;
    const H = map.tilesHigh;
    const [fa, fb] = THEME_FLOOR[theme];
    const warmAGid = tileId("FLOOR_WARM_A") + 1;
    const warmBGid = tileId("FLOOR_WARM_B") + 1;
    const cols = tilesV2.cols;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, map.widthPx, map.heightPx);

    const drawTile = (frameIdx: number, tx: number, ty: number) => {
      const sx = (frameIdx % cols) * TILE_SIZE;
      const sy = Math.floor(frameIdx / cols) * TILE_SIZE;
      ctx.drawImage(
        srcImg,
        sx,
        sy,
        TILE_SIZE,
        TILE_SIZE,
        tx * TILE_SIZE,
        ty * TILE_SIZE,
        TILE_SIZE,
        TILE_SIZE,
      );
    };

    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const gid = this.floorLayerData[ty * W + tx] ?? 0;
        if (gid === 0) continue;
        const isThemeable = gid === warmAGid || gid === warmBGid;
        const frame = isThemeable ? tileId((tx + ty) % 2 === 0 ? fa : fb) : gid - 1;
        drawTile(frame, tx, ty);
      }
    }
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const gid = this.decorLayerData[ty * W + tx] ?? 0;
        if (gid === 0) continue;
        drawTile(gid - 1, tx, ty);
      }
    }
    tex.refresh();
  }

  private renderSlotSigns() {
    if (!this.sys || this.sys.settings.status >= Phaser.Scenes.SHUTDOWN) return;
    for (const t of this.slotLabels.values()) t.destroy();
    this.slotLabels.clear();
    this.privateLabels.clear();
    for (const r of this.slotOutlines) r.destroy();
    this.slotOutlines = [];
    for (const w of this.dynamicWalls) w.destroy();
    this.dynamicWalls = [];
    for (const d of this.dynamicDoors) {
      d.left.destroy();
      d.right.destroy();
    }
    this.dynamicDoors = [];

    const map = this.activeMap();
    const glassH = tileId("GLASS_H");
    const glassV = tileId("GLASS_V");
    const doorClosedL = tileId("DOOR_CLOSED_L");
    const doorClosedR = tileId("DOOR_CLOSED_R");

    for (const s of this.resolvedSlots) {
      // Closed custom/team areas get real glass walls + a working animated sliding door.
      if (s.areaId === "open" && s.isClosed) {
        const x0 = Math.floor(s.x / TILE_SIZE);
        const y0 = Math.floor(s.y / TILE_SIZE);
        const x1 = Math.floor((s.x + s.width) / TILE_SIZE) - 1;
        const y1 = Math.floor((s.y + s.height) / TILE_SIZE) - 1;
        const doorOnSouth = y0 <= 12;
        const doorY = doorOnSouth ? y1 : y0;
        const doorX = Math.floor((x0 + x1) / 2);

        for (let tx = x0; tx <= x1; tx++) {
          const isDoorTile = tx === doorX || tx === doorX + 1;
          if (y0 > 1 && !(!doorOnSouth && isDoorTile)) {
            this.dynamicWalls.push(
              this.add
                .image(tx * TILE_SIZE + 16, y0 * TILE_SIZE + 16, "tilesV2", glassH)
                .setDepth((y0 + 1) * TILE_SIZE),
            );
          }
          if (y1 < map.tilesHigh - 2 && !(doorOnSouth && isDoorTile)) {
            this.dynamicWalls.push(
              this.add
                .image(tx * TILE_SIZE + 16, y1 * TILE_SIZE + 16, "tilesV2", glassH)
                .setDepth((y1 + 1) * TILE_SIZE),
            );
          }
        }
        for (let ty = y0; ty <= y1; ty++) {
          if (x0 > 1) {
            this.dynamicWalls.push(
              this.add
                .image(x0 * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", glassV)
                .setDepth((ty + 1) * TILE_SIZE - 1),
            );
          }
          if (x1 < map.tilesWide - 2) {
            this.dynamicWalls.push(
              this.add
                .image(x1 * TILE_SIZE + 16, ty * TILE_SIZE + 16, "tilesV2", glassV)
                .setDepth((ty + 1) * TILE_SIZE - 1),
            );
          }
        }
        const left = this.add
          .image(doorX * TILE_SIZE + 16, doorY * TILE_SIZE + 16, "tilesV2", doorClosedL)
          .setDepth((doorY + 1) * TILE_SIZE);
        const right = this.add
          .image((doorX + 1) * TILE_SIZE + 16, doorY * TILE_SIZE + 16, "tilesV2", doorClosedR)
          .setDepth((doorY + 1) * TILE_SIZE);
        this.dynamicDoors.push({
          cx: (doorX + 1) * TILE_SIZE,
          cy: doorY * TILE_SIZE + 16,
          left,
          right,
          open: false,
        });
      } else if (s.areaId === "open" && s.spaceType === "town_hall") {
        const colorNum = parseInt((s.color || "#2f6fed").replace("#", ""), 16);
        const rect = this.add
          .rectangle(
            s.x + s.width / 2,
            s.y + s.height / 2,
            s.width - 4,
            s.height - 4,
            colorNum,
            0.06,
          )
          .setStrokeStyle(2.5, colorNum, 0.7)
          .setDepth(5);
        this.slotOutlines.push(rect);
      }
      if (s.areaId !== "open") {
        const sign = this.add
          .text(s.x + s.width / 2, s.y + s.height + 26, `● ${s.name} · Closed (0)`, {
            fontFamily: "system-ui, sans-serif",
            fontSize: "9.5px",
            fontStyle: "bold",
            color: "#f1f5f9",
            backgroundColor: "#0f172ab8",
            padding: { x: 6, y: 2 },
            resolution: 2,
          })
          .setOrigin(0.5, 0)
          .setDepth(1500);
        this.privateLabels.set(s.areaId, sign);
        this.slotLabels.set(s.id, sign);
      } else if (s.spaceType === "reception") {
        const recX = s.x + s.width / 2;
        const recY =
          this.templateId === "studio"
            ? s.y + 2.45 * TILE_SIZE
            : this.templateId === "campus"
              ? s.y + 4.25 * TILE_SIZE
              : s.y + 3.45 * TILE_SIZE;
        const sign = this.add
          .text(recX, recY, `${this.officeName} · RECEPTION`, {
            fontFamily: "system-ui, sans-serif",
            fontSize: "9.5px",
            fontStyle: "bold",
            color: "#fef3c7",
            backgroundColor: "#0f172ab3",
            padding: { x: 6, y: 2 },
            resolution: 2,
          })
          .setOrigin(0.5, 0)
          .setDepth(1450);
        this.slotLabels.set(s.id, sign);
      } else if (s.spaceType === "focus") {
        const sign = this.add
          .text(s.x + s.width / 2, s.y + 12, `${s.name} · Quiet`, {
            fontFamily: "system-ui, sans-serif",
            fontSize: "9.5px",
            fontStyle: "bold",
            color: "#bbf7d0",
            backgroundColor: "#0f172ab3",
            padding: { x: 6, y: 2 },
            resolution: 2,
          })
          .setOrigin(0.5, 0)
          .setDepth(1450);
        this.slotLabels.set(s.id, sign);
      } else {
        const labelY =
          s.spaceType === "cafeteria"
            ? s.y + s.height - 16
            : s.spaceType === "lounge"
              ? this.templateId === "company" && s.id === "lounge"
                ? s.y + 8
                : s.y + s.height - 16
              : s.spaceType === "town_hall"
                ? s.y + 8
                : this.templateId === "studio"
                  ? s.id === "team-1"
                    ? s.y + 10
                    : s.y + 14
                  : s.y + 36;
        const labelX =
          this.templateId === "studio" && s.id === "team-1"
            ? s.x + 4.35 * TILE_SIZE
            : s.x + s.width / 2;
        const suffix = s.isClosed ? (s.accessMode === "team_only" ? " · LOCKED" : " · CLOSED") : "";
        const sign = this.add
          .text(labelX, labelY, `${s.name.toUpperCase()}${suffix}`, {
            fontFamily: "system-ui, sans-serif",
            fontSize: "9.5px",
            fontStyle: "bold",
            color: "#f8fafc",
            backgroundColor: "#0f172aad",
            padding: { x: 6, y: 2 },
            resolution: 2,
          })
          .setOrigin(0.5, 0)
          .setDepth(1450);
        this.slotLabels.set(s.id, sign);
      }
    }

    // Labels for custom added rooms (prefabs) published in floorData
    const addedRooms = this.layoutConfig.floorData?.addedRooms ?? [];
    for (const r of addedRooms) {
      const sign = this.add
        .text(
          r.x + r.width / 2,
          r.y + r.height + 10,
          r.isPrivate ? `● ${r.name} · Closed (0)` : r.name.toUpperCase(),
          {
            fontFamily: "system-ui, sans-serif",
            fontSize: "9.5px",
            fontStyle: "bold",
            color: "#f1f5f9",
            backgroundColor: "#0f172ab8",
            padding: { x: 6, y: 2 },
            resolution: 2,
          },
        )
        .setOrigin(0.5, 0)
        .setDepth(1500);
      if (r.isPrivate) {
        this.privateLabels.set(r.areaId, sign);
      }
      this.slotLabels.set(`added-${r.areaId}`, sign);
    }

    // De-overlap pass: guarantee no two area labels ever intersect each other.
    const placedBounds: { x0: number; y0: number; x1: number; y1: number }[] = [];
    for (const label of this.slotLabels.values()) {
      for (let tries = 0; tries < 6; tries++) {
        const b = label.getBounds();
        const collides = placedBounds.some(
          (o) =>
            b.x < o.x1 + 4 &&
            b.x + b.width > o.x0 - 4 &&
            b.y < o.y1 + 4 &&
            b.y + b.height > o.y0 - 4,
        );
        if (!collides) break;
        label.setY(label.y + Math.ceil(b.height) + 6);
      }
      const finalB = label.getBounds();
      placedBounds.push({
        x0: finalB.x,
        y0: finalB.y,
        x1: finalB.x + finalB.width,
        y1: finalB.y + finalB.height,
      });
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
    const voiceRing = this.add
      .circle(0, 0, 14, 0x10b981, 0.14)
      .setStrokeStyle(1.8, 0x34d399, 0.9)
      .setVisible(false)
      .setDepth(1);
    const emoteText = this.add
      .text(0, 0, "", {
        fontFamily: "system-ui, sans-serif",
        fontSize: "13px",
        backgroundColor: "#18181be6",
        padding: { x: 4, y: 2 },
        resolution: 2,
      })
      .setOrigin(0.5, 1)
      .setVisible(false)
      .setDepth(2050);
    const propText = this.add
      .text(0, 0, "", {
        fontFamily: "system-ui, sans-serif",
        fontSize: "10px",
        resolution: 2,
      })
      .setOrigin(0, 0.5)
      .setVisible(false)
      .setDepth(2010);
    return {
      sprite,
      label,
      statusDot,
      voiceRing,
      emoteText,
      propText,
      avatarId: safeAvatar,
      dir: "down",
      moving: false,
      status,
      posture: "stand",
      heldItem: "",
      emote: "",
      emoteSeq: 0,
      lastActiveAt: performance.now(),
      voiceLevel: 0,
    };
  }

  private spawnRipple(x: number, y: number, color: number) {
    if (this.reducedMotion) return;
    const ring = this.add
      .circle(x, y - 4, 6, color, 0.25)
      .setStrokeStyle(2, color, 0.8)
      .setDepth(4);
    this.tweens.add({
      targets: ring,
      radius: 26,
      alpha: 0,
      duration: 480,
      ease: "Cubic.easeOut",
      onComplete: () => ring.destroy(),
    });
  }

  private placeFigure(f: Figure, x: number, y: number, time = 0) {
    // Feet sit on (x, y); when seated, tuck into the cushion according to chair orientation:
    // UP desk chairs have cushions higher in the tile; LEFT/RIGHT/DOWN chairs & sofas sit lower.
    const seated = f.posture === "sit" || f.posture === "type";
    const seatY = seated ? (f.dir === "up" ? -2 : f.dir === "down" ? 4 : 6) : 0;
    const seatX = seated ? (f.dir === "right" ? 2 : f.dir === "left" ? -2 : 0) : 0;
    if (seated) {
      f.sprite.setCrop(0, 0, TILE_SIZE, f.dir === "up" ? 22 : 26);
    } else {
      f.sprite.setCrop();
    }
    const danceBounce =
      !this.reducedMotion && f.emote === "dance" ? Math.abs(Math.sin(time * 0.012)) * -5 : 0;
    const typeJitter =
      !this.reducedMotion && f.posture === "type" ? Math.sin(time * 0.025) * 0.6 : 0;
    f.sprite.setPosition(x + seatX + typeJitter, y - 10 + seatY + danceBounce).setDepth(y);
    f.label.setPosition(x, y - 30 + seatY);
    f.statusDot.setPosition(x - f.label.width / 2 - 4, f.label.y - f.label.height / 2);

    // Voice-level talking ring
    if (f.voiceLevel > 6) {
      const pulse = this.reducedMotion ? 1 : 1 + Math.sin(time * 0.014) * 0.08;
      const scale = (0.95 + (f.voiceLevel / 100) * 0.45) * pulse;
      f.voiceRing
        .setPosition(x, y - 6 + seatY)
        .setScale(scale)
        .setDepth(Math.max(1, y - 2))
        .setVisible(true);
    } else {
      f.voiceRing.setVisible(false);
    }

    // Idle "Zzz" after 60s of stillness / away (reactions use floating emojis only)
    const isIdleZzz =
      !f.emote && (f.status === "away" || performance.now() - f.lastActiveAt > 60_000);
    if (isIdleZzz) {
      const bob = this.reducedMotion ? 0 : Math.sin(time * 0.004) * 2;
      f.emoteText
        .setText("Zzz")
        .setPosition(x + 6, y - 44 + seatY + bob)
        .setVisible(true);
    } else {
      f.emoteText.setVisible(false);
    }

    // Contextual status / posture / carried item prop icon
    let prop = "";
    if (f.status === "busy") prop = "🎧";
    else if (f.status === "away") prop = "📱";
    else if (f.heldItem === "coffee" || f.posture === "coffee") prop = "☕";
    else if (f.heldItem === "water") prop = "💧";
    else if (f.heldItem === "snack") prop = "🥐";
    else if (f.posture === "type") prop = "⌨️";
    if (prop) {
      if (prop === "🎧") {
        // Headphones sit cleanly at head height
        f.propText
          .setOrigin(0.5, 0.5)
          .setDepth(Math.max(1, y + 2))
          .setText(prop)
          .setPosition(x, y - 20 + seatY)
          .setVisible(true);
      } else {
        // All held/used props (keyboard, coffee cup, water, snack, phone) sit IN FRONT of the person
        // in their facing direction — never floating off to the side.
        const isKb = prop === "⌨️";
        const frontPos =
          f.dir === "up"
            ? { px: x, py: isKb ? y - 26 : y - 24, depth: Math.max(1, y - 1) }
            : f.dir === "down"
              ? { px: x, py: y - 2 + seatY, depth: y + 2 }
              : f.dir === "left"
                ? { px: x - 11, py: y - 8 + seatY, depth: y + 2 }
                : { px: x + 11, py: y - 8 + seatY, depth: y + 2 };
        f.propText
          .setOrigin(0.5, 0.5)
          .setDepth(frontPos.depth)
          .setText(prop)
          .setPosition(frontPos.px, frontPos.py)
          .setVisible(true);
      }
    } else {
      f.propText.setVisible(false);
    }
  }

  private show(f: Figure, dir: Direction, moving: boolean) {
    const state = moving
      ? "walk"
      : EMOTE_ANIMATION[f.emote] || (f.voiceLevel > 6 ? "talk" : "idle");
    const animKey = `${state}-${f.avatarId}-${dir}`;
    const firstFrame = AVATAR_STATES[state]?.[0] ?? 0;
    if (this.reducedMotion && !moving) {
      f.sprite.stop();
      f.sprite.setFrame(frameOf(f.avatarId, dir, firstFrame));
    } else if (this.anims.exists(animKey)) {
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
    this.updateOthers(time, deltaMs);
    this.updateMonitorGlows(time);
    this.updateInteractiveObjects(time, deltaMs);
    this.updateSpotlight(deltaMs);
    this.updateSlotLabelVisibility(deltaMs);
    this.updateDoors();
    this.updateProximityRing(deltaMs);
    this.updateHud(time);
  }

  private initObjectVisuals() {
    // Shared soft radial glow textures (baked once, reused by all lamps & arcades)
    if (!this.textures.exists("lamp-glow")) {
      const tex = this.textures.createCanvas("lamp-glow", 96, 96);
      if (tex) {
        const ctx = tex.getContext();
        const grad = ctx.createRadialGradient(48, 48, 2, 48, 48, 44);
        grad.addColorStop(0, "rgba(255, 234, 165, 0.18)");
        grad.addColorStop(0.45, "rgba(255, 224, 130, 0.06)");
        grad.addColorStop(1, "rgba(255, 210, 100, 0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 96, 96);
        tex.refresh();
      }
    }
    if (!this.textures.exists("arcade-glow")) {
      const tex = this.textures.createCanvas("arcade-glow", 80, 80);
      if (tex) {
        const ctx = tex.getContext();
        const grad = ctx.createRadialGradient(40, 40, 2, 40, 40, 36);
        grad.addColorStop(0, "rgba(56, 189, 248, 0.16)");
        grad.addColorStop(0.5, "rgba(168, 85, 247, 0.06)");
        grad.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 80, 80);
        tex.refresh();
      }
    }

    const map = this.activeMap();
    for (const obj of map.objects) {
      if (obj.kind === "lamp") {
        const glow = this.add
          .image(obj.x, obj.y + 4, "lamp-glow")
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDepth(2);
        this.lampGlows.set(obj.id, glow);
      } else if (obj.kind === "coffee_machine") {
        for (let i = 0; i < 2; i++) {
          const dot = this.add
            .circle(obj.x + (i === 0 ? -2 : 2), obj.y - 10, 2, 0xffffff, 0.32)
            .setDepth(obj.y + 18)
            .setVisible(!this.reducedMotion);
          this.steamWisps.push({
            dot,
            ox: obj.x + (i === 0 ? -2 : 2),
            oy: obj.y - 10,
            phase: i * Math.PI,
          });
        }
      } else if (obj.kind === "pet") {
        const row = petRowForId(obj.id);
        const species = petSpeciesForId(obj.id);
        const startFrame = row * PET_FRAMES;
        this.petPos.set(obj.id, { x: obj.x, y: obj.y });
        this.petFacing.set(obj.id, "right");
        this.petHopPhase.set(obj.id, 0);
        const shadow = this.add
          .ellipse(obj.x, obj.y + 11, 18, 6, 0x18181b, 0.22)
          .setDepth(obj.y - 1);
        this.petShadows.set(obj.id, shadow);
        const sp = this.add.sprite(obj.x, obj.y, "pets", startFrame).setScale(0.75).setDepth(obj.y);
        if (!this.reducedMotion) sp.play(`pet-${species}-idle`);
        this.petSprites.set(obj.id, sp);
        // Borderless floating emote (shown only on interaction, e.g. ❤️; sleep uses built-in pixel z/Z)
        const bubble = this.add
          .text(obj.x, obj.y - 18, "", {
            fontFamily: "system-ui, sans-serif",
            fontSize: "12px",
            resolution: 2,
          })
          .setOrigin(0.5, 1)
          .setShadow(0, 1, "rgba(0,0,0,0.45)", 2)
          .setVisible(false)
          .setDepth(2020);
        this.petBubbles.set(obj.id, bubble);
      } else if (obj.kind === "tv") {
        const tv = this.add
          .sprite(obj.x, obj.y, "props", PROP_ROW.tv * PROP_FRAMES)
          .setScale(0.75)
          .setDepth(obj.y + 8);
        if (!this.reducedMotion) tv.play("prop-tv");
        this.tvSprites.set(obj.id, tv);
      } else if (obj.kind === "speaker") {
        const spk = this.add
          .sprite(obj.x, obj.y, "props", PROP_ROW.speaker * PROP_FRAMES)
          .setScale(0.75)
          .setDepth(obj.y + 4);
        this.speakerSprites.set(obj.id, spk);
        const noteTxt = this.add
          .text(obj.x, obj.y - 16, "🎵", { fontSize: "11px", resolution: 2 })
          .setOrigin(0.5, 1)
          .setVisible(false)
          .setDepth(2015);
        this.speakerBubbles.set(obj.id, noteTxt);
      } else if (obj.kind === "arcade") {
        const arc = this.add
          .sprite(obj.x, obj.y, "props", PROP_ROW.arcade * PROP_FRAMES)
          .setScale(0.75)
          .setDepth(obj.y + 4);
        if (!this.reducedMotion) arc.play("prop-arcade");
        this.arcadeSprites.set(obj.id, arc);
        const arcGlow = this.add
          .image(obj.x, obj.y + 2, "arcade-glow")
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDepth(2);
        this.arcadeGlows.push({ img: arcGlow, phase: obj.x * 0.05 });
      } else if (obj.kind === "gong") {
        const gong = this.add
          .sprite(obj.x, obj.y, "props", PROP_ROW.gong * PROP_FRAMES)
          .setScale(0.75)
          .setDepth(obj.y + 4);
        this.gongSprites.set(obj.id, gong);
      }
    }
  }

  private spawnFloatingEmoji(x: number, y: number, emoji: string) {
    if (this.reducedMotion || !emoji) return;
    for (let i = 0; i < 3; i++) {
      const ox = (Math.random() - 0.5) * 18;
      const txt = this.add
        .text(x + ox, y - 34, emoji, { fontSize: "13px", resolution: 2 })
        .setOrigin(0.5, 0.5)
        .setDepth(2100);
      this.tweens.add({
        targets: txt,
        y: y - 72 - Math.random() * 18,
        x: x + ox + (Math.random() - 0.5) * 16,
        alpha: 0,
        duration: 1100 + i * 160,
        ease: "Cubic.easeOut",
        onComplete: () => txt.destroy(),
      });
    }
  }

  private spawnConfetti(cx: number, cy: number, count = 26) {
    if (this.reducedMotion) return;
    const colors = [0xef4444, 0xf59e0b, 0x10b981, 0x3b82f6, 0xec4899, 0xa855f7];
    for (let i = 0; i < count; i++) {
      const color = colors[i % colors.length]!;
      const sq = this.add.rectangle(cx, cy, 5, 5, color, 1).setDepth(2150);
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const dist = 45 + Math.random() * 95;
      this.tweens.add({
        targets: sq,
        x: cx + Math.cos(angle) * dist,
        y: cy + Math.sin(angle) * dist + 22,
        angle: (Math.random() - 0.5) * 360,
        alpha: 0,
        duration: 1100 + Math.random() * 500,
        ease: "Cubic.easeOut",
        onComplete: () => sq.destroy(),
      });
    }
  }

  private findObjectUnderPoint(wx: number, wy: number): MapObjectDef | null {
    // Pets are mobile: only hit-test their live rendered sprite position (snug 14px radius).
    let bestPet: MapObjectDef | null = null;
    let bestDist = 14;
    for (const obj of this.activeMap().objects) {
      if (obj.kind !== "pet") continue;
      const sp = this.petSprites.get(obj.id);
      if (!sp) continue;
      const d = Math.hypot(wx - sp.x, wy - sp.y);
      if (d <= bestDist) {
        bestDist = d;
        bestPet = { ...obj, x: sp.x, y: sp.y, approachX: sp.x, approachY: sp.y };
      }
    }
    if (bestPet) return bestPet;

    // Tight per-kind hit-testing so hover only activates when the cursor is actually over the prop.
    let bestObj: MapObjectDef | null = null;
    let bestObjDist = Infinity;
    for (const obj of this.activeMap().objects) {
      if (obj.kind === "pet") continue;
      if (obj.kind === "coffee_machine") {
        if (wx >= obj.x - 10 && wx <= obj.x + 10 && wy >= obj.y - 14 && wy <= obj.y + 4) {
          const d = Math.hypot(wx - obj.x, wy - (obj.y - 5));
          if (d < bestObjDist) {
            bestObjDist = d;
            bestObj = obj;
          }
        }
        continue;
      }
      if (obj.kind === "snack_shelf") {
        if (wx >= obj.x - 12 && wx <= obj.x + 12 && wy >= obj.y - 9 && wy <= obj.y + 9) {
          const d = Math.hypot(wx - obj.x, wy - obj.y);
          if (d < bestObjDist) {
            bestObjDist = d;
            bestObj = obj;
          }
        }
        continue;
      }
      if (obj.kind === "whiteboard") {
        if (wx >= obj.x - 30 && wx <= obj.x + 30 && wy >= obj.y - 14 && wy <= obj.y + 14) {
          const d = Math.hypot(wx - obj.x, wy - obj.y);
          if (d < bestObjDist) {
            bestObjDist = d;
            bestObj = obj;
          }
        }
        continue;
      }
      const d = Math.hypot(wx - obj.x, wy - obj.y);
      if (d <= 13 && d < bestObjDist) {
        bestObjDist = d;
        bestObj = obj;
      }
    }
    return bestObj;
  }

  private walkToAndInteractObject(obj: MapObjectDef, action: string) {
    const liveSt = this.room.state.objects.get(obj.id);
    const tx = liveSt ? liveSt.x : obj.x;
    const ty = liveSt ? liveSt.y : obj.y;
    const spec = OBJECT_SPECS[obj.kind];
    const dLive = Math.hypot(this.pos.x - tx, this.pos.y - ty);
    const dApp = Math.hypot(this.pos.x - obj.approachX, this.pos.y - obj.approachY);

    if (Math.min(dLive, dApp) <= spec.maxDistancePx - 8) {
      this.pendingObjectAction = null;
      this.triggerObjectAction(obj, action);
      return;
    }

    this.pendingObjectAction = { objectId: obj.id, action };
    this.pendingSeatId = null;
    const map = this.activeMap();
    const start = isBoxBlocked(map, this.pos.x, this.pos.y) ? this.currentStandOrigin() : this.pos;
    this.path = findPath(map, start, { x: obj.approachX, y: obj.approachY });
    if (this.path.length === 0) {
      this.pendingObjectAction = null;
    }
  }

  private triggerObjectAction(obj: MapObjectDef, action: string) {
    if (obj.kind === "whiteboard" && action === "open") {
      this.bus.emit("openWhiteboard", { objectId: obj.id, label: obj.label });
      return;
    }
    if (obj.kind === "tv" && action === "watch") {
      this.bus.emit("openTv", { objectId: obj.id, label: obj.label });
      return;
    }
    if (obj.kind === "arcade" && action === "play") {
      this.bus.emit("openArcade", { objectId: obj.id, label: obj.label });
      return;
    }
    this.room.send(MSG.objectInteract, { objectId: obj.id, action });
  }

  private updateInteractiveObjects(time: number, deltaMs: number) {
    const dt = Math.min(deltaMs, 60) / 1000;

    // Gentle plant sway + ambient micro-animations (skipped when reducedMotion)
    if (!this.reducedMotion) {
      for (const p of this.plantSprites) {
        p.img.rotation = Math.sin(time * 0.0018 + p.phase) * 0.028;
      }
      for (const ag of this.arcadeGlows) {
        ag.img.setAlpha(0.75 + Math.sin(time * 0.0035 + ag.phase) * 0.25);
      }
      for (const led of this.serverLeds) {
        led.rect.setAlpha(Math.sin(time * 0.0045 + led.phase) > 0.15 ? 0.9 : 0.15);
      }
      for (const w of this.steamWisps) {
        const cycle = (((time * 0.00055 + w.phase / (Math.PI * 2)) % 1) + 1) % 1;
        w.dot
          .setPosition(w.ox + Math.sin(cycle * Math.PI * 2) * 2.5, w.oy - cycle * 12)
          .setScale(0.7 + cycle * 0.9)
          .setAlpha(Math.sin(cycle * Math.PI) * 0.32);
      }
    }

    let maxSpeakerVol = 0;
    for (const [id, st] of this.room.state.objects.entries()) {
      const prevSeq = this.lastObjectSeq.get(id);
      if (prevSeq !== undefined && st.seq !== prevSeq) {
        const nearSound = Math.hypot(this.pos.x - st.x, this.pos.y - st.y) <= 220;
        if (st.kind === "gong") {
          soundEngine.playGong();
          this.spawnConfetti(st.x, st.y, 32);
          const gongSp = this.gongSprites.get(id);
          if (gongSp && !this.reducedMotion) gongSp.play("prop-gong");
        } else if (nearSound) {
          if (st.kind === "coffee_machine") soundEngine.playCoffeeBrew();
          else if (st.kind === "water_cooler") soundEngine.playWaterPour();
          else if (st.kind === "snack_shelf") soundEngine.playMunch();
          else if (st.kind === "lamp") soundEngine.playSwitch();
          else if (st.kind === "pet") soundEngine.playPetChirp(petSpeciesForId(id));
        }
      }
      this.lastObjectSeq.set(id, st.seq);

      if (st.kind === "lamp") {
        const glow = this.lampGlows.get(id);
        if (glow) {
          glow.setVisible(st.toggled);
          if (st.toggled && !this.reducedMotion) {
            glow.setAlpha(0.9 + Math.sin(time * 0.003 + st.x) * 0.1);
          }
        }
      } else if (st.kind === "speaker") {
        const spk = this.speakerSprites.get(id);
        if (spk) {
          if (st.toggled && !this.reducedMotion) {
            spk.play("prop-speaker", true);
          } else {
            spk.stop();
            spk.setFrame(PROP_ROW.speaker * PROP_FRAMES);
          }
        }
        const bubble = this.speakerBubbles.get(id);
        if (bubble) {
          bubble.setVisible(st.toggled);
          if (st.toggled && !this.reducedMotion) {
            bubble.setPosition(st.x, st.y - 16 + Math.sin(time * 0.006) * 3);
          }
        }
        if (st.toggled) {
          const d = Math.hypot(this.pos.x - st.x, this.pos.y - st.y);
          if (d < 220) {
            maxSpeakerVol = Math.max(maxSpeakerVol, 1 - d / 220);
          }
        }
      } else if (st.kind === "pet") {
        const sp = this.petSprites.get(id);
        const shadow = this.petShadows.get(id);
        const bubble = this.petBubbles.get(id);
        const pos = this.petPos.get(id);
        if (!sp || !bubble || !pos) continue;
        const species = petSpeciesForId(id);
        const row = petRowForId(id);
        const base = row * PET_FRAMES;

        const distLeft = Math.hypot(st.x - pos.x, st.y - pos.y);
        const isMoving = distLeft > 1.5;

        // Species-specific locomotion speed & vertical airborne trait
        let lift = 0;
        let speedRate = 2.8;
        if (species === "bird") {
          // Pip flies smoothly with buoyant wing-flutter lift
          speedRate = 3.8;
        } else if (species === "frog") {
          // Pebble leaps in rhythmic frog jumps with brief landing pauses
          speedRate = 4.2;
        } else if (species === "bunny") {
          // Clover hops briskly across tiles
          speedRate = 3.6;
        }

        const k = 1 - Math.exp(-dt * speedRate);
        let dx = (st.x - pos.x) * k;
        let dy = (st.y - pos.y) * k;

        if (!this.reducedMotion && isMoving) {
          if (species === "bird") {
            // Sustained flight altitude + rapid flutter bob
            const flightFactor = Math.min(1, distLeft / 18);
            lift = flightFactor * (11 + Math.sin(time * 0.026) * 3);
          } else if (species === "frog") {
            // Distinct parabolic frog leap cycle (pause on ground, then high spring arc)
            const prevPhase = this.petHopPhase.get(id) ?? 0;
            const nextPhase = (prevPhase + dt * 2.1) % 1;
            this.petHopPhase.set(id, nextPhase);
            if (nextPhase < 0.25) {
              // Brief crouch before leaping
              dx *= 0.15;
              dy *= 0.15;
              lift = 0;
            } else {
              const airT = (nextPhase - 0.25) / 0.75;
              dx *= 1.45;
              dy *= 1.45;
              lift = Math.sin(airT * Math.PI) * 14;
            }
          } else if (species === "bunny") {
            // Quick springy bunny hops
            const prevPhase = this.petHopPhase.get(id) ?? 0;
            const nextPhase = (prevPhase + dt * 3.2) % 1;
            this.petHopPhase.set(id, nextPhase);
            lift = Math.sin(nextPhase * Math.PI) * 9;
          } else {
            // Subtle natural trot bounce for 4-legged pets
            lift = Math.abs(Math.sin(time * 0.014)) * 1.5;
          }
        } else {
          this.petHopPhase.set(id, 0);
        }

        pos.x += dx;
        pos.y += dy;
        if (Math.abs(dx) > 0.08) {
          this.petFacing.set(id, dx < 0 ? "left" : "right");
        }
        const facing = this.petFacing.get(id) ?? "right";

        if (this.reducedMotion) {
          sp.stop();
          const staticFrame =
            st.mood === "sleep" ? base + 6 : st.mood === "happy" ? base + 8 : base + 0;
          sp.setFrame(staticFrame);
        } else if (st.mood === "happy") {
          sp.play({ key: `pet-${species}-happy`, repeat: -1 }, true);
        } else if (st.mood === "sleep") {
          sp.play({ key: `pet-${species}-sleep`, repeat: -1 }, true);
        } else if (isMoving) {
          sp.play({ key: `pet-${species}-walk-${facing}`, repeat: -1 }, true);
        } else {
          sp.play({ key: `pet-${species}-idle`, repeat: -1 }, true);
        }

        const happyHop =
          !this.reducedMotion && st.mood === "happy"
            ? Math.abs(Math.sin(time * 0.014)) * (species === "frog" || species === "bunny" ? 9 : 5)
            : 0;
        const totalLift = lift + happyHop;
        sp.setPosition(pos.x, pos.y - totalLift).setDepth(
          pos.y + (species === "bird" && isMoving ? 24 : 0),
        );
        if (shadow) {
          const shadowScale = Math.max(0.5, 1 - totalLift / 28);
          shadow
            .setPosition(pos.x, pos.y + 11)
            .setScale(shadowScale, shadowScale)
            .setAlpha(Math.max(0.1, 0.22 - totalLift * 0.006))
            .setDepth(pos.y - 1);
        }
        if (st.mood === "happy") {
          bubble
            .setText("❤️")
            .setPosition(pos.x, pos.y - 18 - totalLift)
            .setVisible(true);
        } else {
          // Sleep frames already have animated pixel z/Z baked into pets.png
          bubble.setVisible(false);
        }
      }
    }
    soundEngine.setSpeakerProximity(maxSpeakerVol);

    // Keep active hover highlight synced with pulsing sub-rects and animated pets/props
    if (this.hoveredObject) {
      const k = this.hoveredObject.kind;
      if (k === "pet" || k === "tv" || k === "speaker" || k === "arcade" || k === "gong") {
        const target = this.buildObjectHighlightTarget(this.hoveredObject, this.hoveredColor);
        if (target) this.interactableHighlight.show(target, time);
        if (k === "pet") {
          const sp = this.petSprites.get(this.hoveredObject.id);
          if (sp) this.seatHoverTip.setPosition(sp.x, sp.y - 18);
        }
      } else {
        this.interactableHighlight.update(time);
      }
    } else {
      this.interactableHighlight.update(time);
    }
  }

  private handleRightClick(pointer: Phaser.Input.Pointer) {
    const wx = pointer.worldX;
    const wy = pointer.worldY;
    const map = this.activeMap();
    const selfPlayer = this.room.state.players.get(this.room.sessionId);
    const ev = pointer.event as MouseEvent;
    const screenX = ev?.clientX ?? pointer.x;
    const screenY = ev?.clientY ?? pointer.y;

    let target: MapContextTarget | null = null;

    // 1. Person under cursor
    for (const [sid, p] of this.room.state.players.entries()) {
      if (sid === this.room.sessionId) continue;
      if (Math.hypot(wx - p.x, wy - (p.y - 8)) <= 22) {
        target = {
          kind: "person",
          sessionId: sid,
          name: p.name,
          x: p.x,
          y: p.y,
          areaId: p.areaId,
          status: p.status,
        };
        break;
      }
    }

    // 2. Closed door under cursor (static meeting room door or dynamic closed-area door)
    if (!target) {
      const allDoors = [...this.doors, ...this.dynamicDoors];
      const nearDoor = allDoors.find((d) => Math.hypot(wx - d.cx, wy - d.cy) <= 30);
      if (nearDoor) {
        // Find the closed slot closest to this door
        const doorSlot =
          this.resolvedSlots.find(
            (s) =>
              s.isClosed &&
              nearDoor.cx >= s.x - TILE_SIZE &&
              nearDoor.cx <= s.x + s.width + TILE_SIZE &&
              nearDoor.cy >= s.y - TILE_SIZE &&
              nearDoor.cy <= s.y + s.height + TILE_SIZE,
          ) ?? null;
        if (doorSlot) {
          const allowed =
            !selfPlayer ||
            this.admittedSlots.has(doorSlot.id) ||
            canEnterSlot(doorSlot, {
              isOwner: selfPlayer.isOwner,
              teamId: selfPlayer.teamId || null,
            });
          target = {
            kind: "door",
            slotId: doorSlot.id,
            slotName: doorSlot.name,
            x: doorSlot.spawnX,
            y: doorSlot.spawnY,
            canEnter: allowed,
            ...(allowed
              ? {}
              : {
                  reason:
                    doorSlot.accessMode === "team_only"
                      ? "Team-only room — knock to ask someone inside to let you in."
                      : "Closed room.",
                }),
          };
        }
      }
    }

    // 3. Interactive object under cursor
    if (!target) {
      const obj = this.findObjectUnderPoint(wx, wy);
      if (obj) {
        const st = this.room.state.objects.get(obj.id);
        target = {
          kind: "object",
          objectId: obj.id,
          objectKind: obj.kind,
          label: obj.label,
          x: st ? st.x : obj.x,
          y: st ? st.y : obj.y,
          approachX: obj.approachX,
          approachY: obj.approachY,
          lockedByName:
            st?.lockedBy && st.lockedBy !== this.room.sessionId
              ? st.lockedByName || "Someone"
              : null,
          toggled: Boolean(st?.toggled),
        };
      }
    }

    // 4. Seat under cursor
    if (!target) {
      const seat = seatAt(map, wx, wy, 13);
      if (seat) {
        const occId = this.room.state.seats.get(seat.id) ?? null;
        const occName = occId ? (this.room.state.players.get(occId)?.name ?? null) : null;
        target = {
          kind: "seat",
          seatId: seat.id,
          x: seat.x,
          y: seat.y,
          approachX: seat.approachX,
          approachY: seat.approachY,
          occupantSessionId: occId,
          occupantName: occName,
          isSelf: occId === this.room.sessionId,
        };
      }
    }

    // 4. Floor
    if (!target) {
      target = {
        kind: "floor",
        x: Math.round(wx),
        y: Math.round(wy),
        walkable: !isBoxBlocked(map, wx, wy),
      };
    }

    this.bus.emit("mapContextMenu", { screenX, screenY, worldX: wx, worldY: wy, target });
  }

  private updateSlotLabelVisibility(deltaMs: number) {
    // Smoothly hide any area label whenever a player or bot name tag comes near it so they never overlap.
    const namePoints: { x: number; y: number }[] = [];
    if (this.me?.label.visible) {
      namePoints.push({ x: this.me.label.x, y: this.me.label.y });
    }
    for (const f of this.others.values()) {
      if (f.label.visible) namePoints.push({ x: f.label.x, y: f.label.y });
    }
    if (this.isDemo) {
      namePoints.push({ x: DEMO_BOT.x, y: DEMO_BOT.y - 26 });
    }

    const fadeStep = this.reducedMotion ? 1 : Math.min(1, (deltaMs / 1000) * 12);
    for (const label of this.slotLabels.values()) {
      const halfW = label.width / 2;
      const cy = label.y + label.height / 2;
      let blocked = false;
      for (const pt of namePoints) {
        if (Math.abs(pt.x - label.x) < halfW + 46 && Math.abs(pt.y - cy) < 24) {
          blocked = true;
          break;
        }
      }
      const targetAlpha = blocked ? 0 : 1;
      const nextAlpha = label.alpha + (targetAlpha - label.alpha) * fadeStep;
      label.setAlpha(Math.abs(nextAlpha - targetAlpha) < 0.02 ? targetAlpha : nextAlpha);
    }
  }

  private updateSpotlight(deltaMs: number) {
    if (!this.spotlightTex || !this.spotlightImg) return;
    if (!this.spotlightEnabled) {
      this.spotlightImg.setVisible(false);
      return;
    }
    this.spotlightImg.setVisible(true);

    const map = this.activeMap();
    const inAreaRect =
      map.areas.find(
        (a) =>
          a.isPrivate &&
          this.pos.x >= a.x &&
          this.pos.x < a.x + a.width &&
          this.pos.y >= a.y &&
          this.pos.y < a.y + a.height,
      ) ?? null;
    const inRoomSlot =
      this.resolvedSlots.find(
        (s) =>
          s.isClosed &&
          this.pos.x >= s.x &&
          this.pos.x < s.x + s.width &&
          this.pos.y >= s.y &&
          this.pos.y < s.y + s.height,
      ) ?? null;
    const isInsideRoom = Boolean(inAreaRect || inRoomSlot);
    if (inAreaRect) {
      this.lastRoomRect = {
        x: inAreaRect.x,
        y: inAreaRect.y,
        w: inAreaRect.width,
        h: inAreaRect.height,
      };
    } else if (inRoomSlot) {
      this.lastRoomRect = {
        x: inRoomSlot.x,
        y: inRoomSlot.y,
        w: inRoomSlot.width,
        h: inRoomSlot.height,
      };
    }

    const targetBlend = isInsideRoom && this.lastRoomRect ? 1 : 0;
    const step = this.reducedMotion ? 1 : Math.min(1, (deltaMs / 1000) * 5.5);
    this.roomSpotlightBlend += (targetBlend - this.roomSpotlightBlend) * step;
    if (Math.abs(targetBlend - this.roomSpotlightBlend) < 0.01) {
      this.roomSpotlightBlend = targetBlend;
    }

    const nowMs = performance.now();
    if (nowMs - this.lastSpotlightAt < 33 && this.lastSpotlightKey !== "") return;
    const qx = Math.round(this.pos.x / 2);
    const qy = Math.round(this.pos.y / 2);
    const qb = Math.round(this.roomSpotlightBlend * 50);
    const qs = Math.round(this.spotlightStrength * 100);
    const key = `${qx},${qy},${qb},${qs},${this.lastRoomRect?.x ?? -1}`;
    if (key === this.lastSpotlightKey) return;
    this.lastSpotlightKey = key;
    this.lastSpotlightAt = nowMs;

    const ctx = this.spotlightTex.getContext();
    const w = this.spotlightTex.width;
    const h = this.spotlightTex.height;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = `rgba(10, 14, 24, ${this.spotlightStrength.toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "destination-out";

    // Open-floor hearing circle: crisp, defined edge matching CONNECT_RADIUS (160 px)
    const circleAlpha = 1 - this.roomSpotlightBlend;
    if (circleAlpha > 0.01) {
      const cx = this.pos.x / 2;
      const cy = this.pos.y / 2;
      const r = CONNECT_RADIUS / 2;
      ctx.fillStyle = `rgba(0,0,0,${circleAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Closed-room full-room illumination matching exact room wall bounds (zero bleed outside walls)
    if (this.roomSpotlightBlend > 0.01 && this.lastRoomRect) {
      const rx = Math.max(0, this.lastRoomRect.x / 2);
      const ry = Math.max(0, this.lastRoomRect.y / 2);
      const rw = this.lastRoomRect.w / 2;
      const rh = this.lastRoomRect.h / 2;
      ctx.save();
      ctx.globalAlpha = this.roomSpotlightBlend;
      ctx.fillStyle = "#000000";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.restore();
    }

    ctx.globalCompositeOperation = "source-over";
    // Subtle crisp rim on the open-floor hearing boundary so the edge reads cleanly
    if (circleAlpha > 0.05) {
      const cx = this.pos.x / 2;
      const cy = this.pos.y / 2;
      const r = CONNECT_RADIUS / 2;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.26 * circleAlpha).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    this.spotlightTex.refresh();
  }

  private buildObjectHighlightTarget(obj: MapObjectDef, color: number): HighlightTarget | null {
    const map = this.activeMap();
    const W = map.tilesWide;
    const tx = Math.floor(obj.x / TILE_SIZE);
    const ty = Math.floor(obj.y / TILE_SIZE);

    if (obj.kind === "coffee_machine") {
      return {
        mode: "sub-rect",
        color,
        rect: { x: obj.x - 9, y: obj.y - 13, w: 18, h: 16 },
        depth: (ty + 1) * TILE_SIZE + 4,
      };
    }
    if (obj.kind === "snack_shelf") {
      return {
        mode: "sub-rect",
        color,
        rect: { x: obj.x - 11, y: obj.y - 8, w: 22, h: 16 },
        depth: (ty + 1) * TILE_SIZE + 4,
      };
    }
    if (obj.kind === "whiteboard") {
      const wbLGid = tileId("WALL_WHITEBOARD_L") + 1;
      const wbRGid = tileId("WALL_WHITEBOARD_R") + 1;
      const leftTx = Math.max(0, Math.round(obj.x / TILE_SIZE) - 1);
      const parts: HighlightSpritePart[] = [];
      for (const cx of [leftTx, leftTx + 1]) {
        const gid = this.wallsLayerData[ty * W + cx] ?? 0;
        if (gid === wbLGid || gid === wbRGid) {
          parts.push({
            textureKey: "tilesV2",
            frame: gid - 1,
            x: cx * TILE_SIZE + 16,
            y: ty * TILE_SIZE + 16,
            depth: (ty + 1) * TILE_SIZE,
          });
        }
      }
      if (parts.length > 0) return { mode: "multi-tile", color, parts };
    }
    if (obj.kind === "pet") {
      const sp = this.petSprites.get(obj.id);
      if (sp) {
        return {
          mode: "silhouette",
          color,
          part: {
            textureKey: "pets",
            frame: sp.frame.name,
            x: sp.x,
            y: sp.y,
            scale: sp.scaleX,
            depth: sp.depth,
          },
        };
      }
    }
    const animatedProp =
      obj.kind === "tv"
        ? this.tvSprites.get(obj.id)
        : obj.kind === "speaker"
          ? this.speakerSprites.get(obj.id)
          : obj.kind === "arcade"
            ? this.arcadeSprites.get(obj.id)
            : obj.kind === "gong"
              ? this.gongSprites.get(obj.id)
              : undefined;
    if (animatedProp) {
      return {
        mode: "silhouette",
        color,
        part: {
          textureKey: "props",
          frame: animatedProp.frame.name,
          x: animatedProp.x,
          y: animatedProp.y,
          scale: animatedProp.scaleX,
          depth: animatedProp.depth,
        },
      };
    }
    const fg = this.furnitureLayerData[ty * W + tx] ?? 0;
    if (fg > 0) {
      return {
        mode: "silhouette",
        color,
        part: {
          textureKey: "tilesV2",
          frame: fg - 1,
          x: tx * TILE_SIZE + 16,
          y: ty * TILE_SIZE + 16,
          depth: (ty + 1) * TILE_SIZE,
        },
      };
    }
    return {
      mode: "sub-rect",
      color,
      rect: { x: obj.x - 12, y: obj.y - 12, w: 24, h: 24 },
      depth: obj.y + 4,
    };
  }

  private buildSeatHighlightTarget(seat: SeatDef, color: number): HighlightTarget {
    const map = this.activeMap();
    const W = map.tilesWide;
    const tx = Math.floor(seat.x / TILE_SIZE);
    const ty = Math.floor(seat.y / TILE_SIZE);

    if (seat.kind === "sofa") {
      const sofaSet = new Set([
        tileId("SOFA_RUST_L") + 1,
        tileId("SOFA_RUST_M") + 1,
        tileId("SOFA_RUST_R") + 1,
        tileId("SOFA_GREEN_L") + 1,
        tileId("SOFA_GREEN_M") + 1,
        tileId("SOFA_GREEN_R") + 1,
      ]);
      // Scan contiguous horizontal sofa tiles so the outline wraps the entire sofa seamlessly
      let startX = tx;
      while (startX > 0 && sofaSet.has(this.furnitureLayerData[ty * W + (startX - 1)] ?? 0)) {
        startX -= 1;
      }
      let endX = tx;
      while (endX + 1 < W && sofaSet.has(this.furnitureLayerData[ty * W + (endX + 1)] ?? 0)) {
        endX += 1;
      }
      const parts: HighlightSpritePart[] = [];
      for (let cx = startX; cx <= endX; cx++) {
        const gid = this.furnitureLayerData[ty * W + cx] ?? 0;
        if (sofaSet.has(gid)) {
          parts.push({
            textureKey: "tilesV2",
            frame: gid - 1,
            x: cx * TILE_SIZE + 16,
            y: ty * TILE_SIZE + 16,
            depth: ty * TILE_SIZE + 14,
          });
        }
      }
      if (parts.length > 0) return { mode: "multi-tile", color, parts };
    }

    const chairGid = this.chairsLayerData[ty * W + tx] ?? 0;
    if (chairGid > 0) {
      return {
        mode: "silhouette",
        color,
        part: {
          textureKey: "tilesV2",
          frame: chairGid - 1,
          x: tx * TILE_SIZE + 16,
          y: ty * TILE_SIZE + 16,
          depth: ty * TILE_SIZE + 6,
        },
      };
    }

    return {
      mode: "sub-rect",
      color,
      rect: { x: seat.x - 12, y: seat.y - 12, w: 24, h: 24 },
      depth: ty * TILE_SIZE + 8,
    };
  }

  private updateSeatHover(pointer: Phaser.Input.Pointer) {
    if (this.manageMode) {
      this.hoveredSeat = null;
      this.hoveredObject = null;
      this.interactableHighlight.clear();
      this.seatHoverTip.setVisible(false);
      return;
    }
    const obj = this.findObjectUnderPoint(pointer.worldX, pointer.worldY);
    this.hoveredObject = obj;
    if (obj) {
      this.hoveredSeat = null;
      const st = this.room.state.objects.get(obj.id);
      const spec = OBJECT_SPECS[obj.kind];
      const busy = Boolean(st?.lockedBy && st.lockedBy !== this.room.sessionId);
      const petName = obj.label.split(" ")[0] || "Pet";
      const tipText = busy
        ? `In use by ${st?.lockedByName || "someone"}`
        : obj.kind === "lamp"
          ? `${obj.label} (${st?.toggled ? "On" : "Off"}) · E`
          : obj.kind === "pet"
            ? `Pet ${petName} · E`
            : `${spec.actions[0]?.label ?? obj.label} · E`;
      const color = busy ? 0xf59e0b : 0x10b981;
      this.hoveredColor = color;
      const target = this.buildObjectHighlightTarget(obj, color);
      if (target) this.interactableHighlight.show(target, this.time.now);
      else this.interactableHighlight.clear();
      this.seatHoverTip
        .setText(tipText)
        .setPosition(obj.x, obj.y - 18)
        .setVisible(true);
      this.input.setDefaultCursor(busy ? "not-allowed" : "pointer");
      return;
    }
    const seat = seatAt(this.activeMap(), pointer.worldX, pointer.worldY, 13);
    this.hoveredSeat = seat;
    if (!seat) {
      this.interactableHighlight.clear();
      this.seatHoverTip.setVisible(false);
      if (!this.isDraggingCamera) this.input.setDefaultCursor("default");
      return;
    }
    const occupantId = this.room.state.seats.get(seat.id);
    if (occupantId === this.room.sessionId) {
      this.hoveredColor = 0x10b981;
      this.interactableHighlight.show(this.buildSeatHighlightTarget(seat, 0x10b981), this.time.now);
      this.seatHoverTip
        .setText("Press E to stand")
        .setPosition(seat.x, seat.y - 18)
        .setVisible(true);
      this.input.setDefaultCursor("pointer");
    } else if (occupantId) {
      const occName = this.room.state.players.get(occupantId)?.name;
      this.hoveredColor = 0xf59e0b;
      this.interactableHighlight.show(this.buildSeatHighlightTarget(seat, 0xf59e0b), this.time.now);
      this.seatHoverTip
        .setText(occName ? `Taken by ${occName}` : "Seat taken")
        .setPosition(seat.x, seat.y - 18)
        .setVisible(true);
      this.input.setDefaultCursor("not-allowed");
    } else {
      this.hoveredColor = 0x2f6fed;
      this.interactableHighlight.show(this.buildSeatHighlightTarget(seat, 0x2f6fed), this.time.now);
      this.seatHoverTip
        .setText("Take seat")
        .setPosition(seat.x, seat.y - 18)
        .setVisible(true);
      this.input.setDefaultCursor("pointer");
    }
  }

  private walkToAndClaimSeat(seat: SeatDef) {
    const dist = Math.hypot(this.pos.x - seat.approachX, this.pos.y - seat.approachY);
    if (dist <= 42) {
      this.pendingSeatId = null;
      this.path = [];
      this.room.send(MSG.seatClaim, { seatId: seat.id });
      return;
    }
    this.pendingSeatId = seat.id;
    const map = this.activeMap();
    const start = isBoxBlocked(map, this.pos.x, this.pos.y) ? this.currentStandOrigin() : this.pos;
    this.path = findPath(map, start, { x: seat.approachX, y: seat.approachY });
    if (this.path.length === 0) {
      this.pendingSeatId = null;
    }
  }

  private currentStandOrigin(): Vec2 {
    const self = this.room.state.players.get(this.room.sessionId);
    if (self?.seatId) {
      const s = this.activeMap().seats.find((seat) => seat.id === self.seatId);
      if (s) return { x: s.approachX, y: s.approachY };
    }
    return this.pos;
  }

  /** For a player seated in a meeting chair, turn toward the active speaker in the same room. */
  private facingForSeat(seat: SeatDef, sessionId: string, areaId: string): Direction {
    if (seat.kind !== "meeting") return seat.facing;
    let bestSpeaker: { x: number; y: number; score: number } | null = null;
    const sharerId = this.room.state.shares.get(areaId);
    for (const [sid, p] of this.room.state.players.entries()) {
      if (sid === sessionId || p.areaId !== areaId) continue;
      const score = (p.voiceLevel > 8 ? p.voiceLevel : 0) + (sid === sharerId ? 15 : 0);
      if (score > 0 && (!bestSpeaker || score > bestSpeaker.score)) {
        bestSpeaker = { x: p.x, y: p.y, score };
      }
    }
    if (!bestSpeaker) return seat.facing;
    const dx = bestSpeaker.x - seat.x;
    const dy = bestSpeaker.y - seat.y;
    if (Math.hypot(dx, dy) < 8) return seat.facing;
    return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down";
  }

  private updateMonitorGlows(time: number) {
    const activeDeskSeats = new Set<string>();
    const map = this.activeMap();
    const pulse = this.reducedMotion ? 0.36 : 0.32 + Math.sin(time * 0.005) * 0.08;
    for (const [seatId] of this.room.state.seats.entries()) {
      const seat = map.seats.find((s) => s.id === seatId);
      if (!seat || seat.kind !== "desk" || seat.deskTx === undefined || seat.deskTy === undefined) {
        continue;
      }
      activeDeskSeats.add(seatId);
      let glow = this.monitorGlows.get(seatId);
      if (!glow) {
        glow = this.add
          .rectangle(
            seat.deskTx * TILE_SIZE + 16,
            seat.deskTy * TILE_SIZE + 11,
            22,
            10,
            0x38bdf8,
            pulse,
          )
          .setDepth((seat.deskTy + 1) * TILE_SIZE + 2);
        this.monitorGlows.set(seatId, glow);
      } else {
        glow.setFillStyle(0x38bdf8, pulse);
      }
    }
    for (const [seatId, glow] of this.monitorGlows.entries()) {
      if (!activeDeskSeats.has(seatId)) {
        glow.destroy();
        this.monitorGlows.delete(seatId);
      }
    }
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

      if (Phaser.Input.Keyboard.JustDown(this.keyE)) {
        const selfNow = this.room.state.players.get(this.room.sessionId);
        if (selfNow?.seatId) {
          this.pendingSeatId = null;
          this.room.send(MSG.seatLeave, {});
        } else {
          const map = this.activeMap();
          let petCandidate: MapObjectDef | null = null;
          let petBestDist = 76;
          for (const o of map.objects) {
            if (o.kind !== "pet") continue;
            const pos = this.petPos.get(o.id);
            if (!pos || !this.petSprites.has(o.id)) continue;
            const d = Math.hypot(pos.x - this.pos.x, pos.y - this.pos.y);
            if (d <= petBestDist) {
              petBestDist = d;
              petCandidate = { ...o, x: pos.x, y: pos.y, approachX: pos.x, approachY: pos.y };
            }
          }
          const rawStatic = nearestObject(map, this.pos.x, this.pos.y, 76);
          const staticCandidate = rawStatic && rawStatic.kind !== "pet" ? rawStatic : null;
          const closestObj =
            petCandidate && staticCandidate
              ? Math.hypot(petCandidate.x - this.pos.x, petCandidate.y - this.pos.y) <
                Math.hypot(staticCandidate.x - this.pos.x, staticCandidate.y - this.pos.y)
                ? petCandidate
                : staticCandidate
              : (staticCandidate ?? petCandidate);
          const nearObj =
            (this.hoveredObject &&
            Math.hypot(this.hoveredObject.x - this.pos.x, this.hoveredObject.y - this.pos.y) <= 110
              ? this.hoveredObject
              : null) ?? closestObj;

          const nearSeat =
            (this.hoveredSeat &&
            !this.room.state.seats.get(this.hoveredSeat.id) &&
            Math.hypot(this.hoveredSeat.x - this.pos.x, this.hoveredSeat.y - this.pos.y) <= 96
              ? this.hoveredSeat
              : null) ??
            nearestSeat(map, this.pos.x, this.pos.y, 72, (id) =>
              Boolean(this.room.state.seats.get(id)),
            );

          if (
            nearObj &&
            (!nearSeat ||
              Math.hypot(nearObj.x - this.pos.x, nearObj.y - this.pos.y) <=
                Math.hypot(nearSeat.x - this.pos.x, nearSeat.y - this.pos.y))
          ) {
            const action = OBJECT_SPECS[nearObj.kind].actions[0]?.id ?? "use";
            this.walkToAndInteractObject(nearObj, action);
          } else if (nearSeat) {
            this.walkToAndClaimSeat(nearSeat);
          }
        }
      }
    }

    if (vx !== 0 || vy !== 0) {
      this.path = [];
      this.pendingSeatId = null;
      if (this.followingSessionId) {
        this.followingSessionId = null;
        this.bus.emit("followStopped", { reason: "manual" });
      }
      if (this.exploringCamera && !this.isDraggingCamera) this.resumeFollow();
    } else if (this.followingSessionId && time - this.lastFollowPathAt > 350) {
      this.lastFollowPathAt = time;
      const target = this.room.state.players.get(this.followingSessionId);
      const selfPlayer = this.room.state.players.get(this.room.sessionId);
      if (!target) {
        this.followingSessionId = null;
        this.bus.emit("followStopped", { reason: "left" });
      } else {
        const destSlot = slotAt(this.resolvedSlots, target.x, target.y);
        if (
          destSlot &&
          selfPlayer &&
          !this.admittedSlots.has(destSlot.id) &&
          !canEnterSlot(destSlot, {
            isOwner: selfPlayer.isOwner,
            teamId: selfPlayer.teamId || null,
          })
        ) {
          this.followingSessionId = null;
          this.path = [];
          this.bus.emit("followStopped", {
            reason: "restricted",
            slotId: destSlot.id,
            slotName: destSlot.name,
          });
        } else if (Math.hypot(target.x - this.pos.x, target.y - this.pos.y) > 46) {
          this.path = findPath(this.activeMap(), this.pos, { x: target.x, y: target.y });
        }
      }
    }

    let pathStepDist: number | null = null;
    if (vx === 0 && vy === 0 && this.path.length > 0) {
      const maxStep = PLAYER_SPEED * dt;
      while (this.path.length > 0) {
        const next = this.path[0]!;
        const dx = next.x - this.pos.x;
        const dy = next.y - this.pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= 2) {
          this.path.shift();
          continue;
        }
        vx = dx;
        vy = dy;
        pathStepDist = Math.min(maxStep, dist);
        break;
      }
    }

    let moved = false;
    if (vx !== 0 || vy !== 0) {
      const len = Math.hypot(vx, vy);
      const stepDist = pathStepDist ?? PLAYER_SPEED * dt;
      const map = this.activeMap();
      // If standing up from a sofa seat (blocking tile), start sliding from the seat's approach tile.
      const before = isBoxBlocked(map, this.pos.x, this.pos.y)
        ? this.currentStandOrigin()
        : this.pos;
      const candidate = moveWithSlide(map, before, (vx / len) * stepDist, (vy / len) * stepDist);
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

    // Complete pending click/E object or seat walk on arrival
    if (!moved && this.path.length === 0 && this.pendingObjectAction) {
      const { objectId, action } = this.pendingObjectAction;
      this.pendingObjectAction = null;
      const obj = this.activeMap().objects.find((o) => o.id === objectId);
      if (obj) this.triggerObjectAction(obj, action);
    }
    if (!moved && this.path.length === 0 && this.pendingSeatId) {
      const targetSeatId = this.pendingSeatId;
      this.pendingSeatId = null;
      this.room.send(MSG.seatClaim, { seatId: targetSeatId });
    }

    // Keep self posture & seat visuals synced with authoritative server seat claim
    const self = this.room.state.players.get(this.room.sessionId);
    const activeSeat = self?.seatId
      ? this.activeMap().seats.find((s) => s.id === self.seatId)
      : undefined;

    if (moved) {
      if (this.localPosture !== "stand") {
        this.localPosture = "stand";
        this.room.send(MSG.posture, { posture: "stand" });
      }
    } else if (activeSeat && self) {
      this.pos = { x: activeSeat.x, y: activeSeat.y };
      this.localPosture = activeSeat.kind === "desk" ? "type" : "sit";
      this.dir = this.facingForSeat(activeSeat, this.room.sessionId, self.areaId);
    } else if (this.path.length === 0) {
      const tx = Math.floor(this.pos.x / TILE_SIZE);
      const ty = Math.floor(this.pos.y / TILE_SIZE);
      const key = `${tx},${ty}`;
      if (this.coffeeSpots.has(key)) {
        if (this.localPosture !== "coffee") {
          this.localPosture = "coffee";
          this.dir = "up";
          this.room.send(MSG.posture, { posture: "coffee", direction: "up" });
        }
      } else if (this.localPosture !== "stand") {
        this.localPosture = "stand";
        this.room.send(MSG.posture, { posture: "stand" });
      }
    }

    // Keep self name/avatar/status/emote/posture/voiceLevel synced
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
      if (moved) {
        this.me.lastActiveAt = performance.now();
        soundEngine.playFootstep();
      }
      const nextSeatId = self.seatId || "";
      if (nextSeatId !== this.lastSelfSeatId) {
        soundEngine.playChair(Boolean(nextSeatId));
        this.lastSelfSeatId = nextSeatId;
      }
      this.me.posture = this.localPosture;
      this.me.heldItem = self.heldItem || "";
      const nextEmote = self.emote || "";
      const nextEmoteSeq = self.emoteSeq || 0;
      if (nextEmote && nextEmoteSeq !== this.me.emoteSeq) {
        this.spawnFloatingEmoji(this.pos.x, this.pos.y, EMOTE_EMOJI[nextEmote] ?? "");
        this.me.lastActiveAt = performance.now();
      }
      this.me.emote = nextEmote;
      this.me.emoteSeq = nextEmoteSeq;
      this.me.voiceLevel = self.voiceLevel || 0;
    }

    this.placeFigure(this.me, this.pos.x, this.pos.y, time);
    this.show(this.me, this.dir, moved);
    this.sendMove(time, moved);
  }

  private updateProximityRing(deltaMs: number) {
    this.proximityRing.setPosition(this.pos.x, this.pos.y);
    const inOpen = areaAt(this.activeMap(), this.pos.x, this.pos.y) === "open";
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
    for (const d of [...this.doors, ...this.dynamicDoors]) {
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
        if (Math.hypot(this.pos.x - d.cx, this.pos.y - d.cy) <= 180) {
          soundEngine.playDoor(shouldOpen);
        }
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

  private updateOthers(time: number, deltaMs: number) {
    const players = this.room.state.players;
    const k = 1 - Math.exp(-(deltaMs / 1000) * REMOTE_CATCHUP);

    for (const [id, p] of players.entries()) {
      if (id === this.room.sessionId) continue;
      let f = this.others.get(id);
      const nextStatus = ((p.status as Status) || "free") as Status;
      if (!f) {
        f = this.makeFigure(p.name, p.avatarId, nextStatus);
        this.placeFigure(f, p.x, p.y, time);
        this.spawnRipple(p.x, p.y, 0x3b82f6);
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
      f.posture = p.posture || "stand";
      f.heldItem = p.heldItem || "";
      const rEmote = p.emote || "";
      const rSeq = p.emoteSeq || 0;
      if (rEmote && rSeq !== f.emoteSeq) {
        this.spawnFloatingEmoji(p.x, p.y, EMOTE_EMOJI[rEmote] ?? "");
        f.lastActiveAt = performance.now();
      }
      f.emote = rEmote;
      f.emoteSeq = rSeq;
      f.voiceLevel = p.voiceLevel || 0;
      const cx = f.sprite.x;
      const cy = f.sprite.y + 10;
      const far = Math.hypot(p.x - cx, p.y - cy) > 160;
      const nx = far ? p.x : cx + (p.x - cx) * k;
      const ny = far ? p.y : cy + (p.y - cy) * k;
      if (p.moving || Math.hypot(p.x - cx, p.y - cy) > 3) {
        f.lastActiveAt = performance.now();
      }
      this.placeFigure(f, nx, ny, time);
      const remoteSeat = p.seatId
        ? this.activeMap().seats.find((s) => s.id === p.seatId)
        : undefined;
      const dir = remoteSeat
        ? this.facingForSeat(remoteSeat, id, p.areaId)
        : (p.direction as Direction) || "down";
      const moving = p.moving || Math.hypot(p.x - nx, p.y - ny) > 1.5;
      this.show(f, dir, moving);
    }
    for (const [id, f] of this.others) {
      if (!players.has(id)) {
        this.spawnRipple(f.sprite.x, f.sprite.y + 10, 0x94a3b8);
        f.sprite.destroy();
        f.label.destroy();
        f.statusDot.destroy();
        f.voiceRing.destroy();
        f.emoteText.destroy();
        f.propText.destroy();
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
    const cam = this.cameras.main;
    const screenX = (this.pos.x - cam.worldView.x) * cam.zoom;
    const screenY = (this.pos.y - 10 - cam.worldView.y) * cam.zoom;
    this.bus.emit("selfScreenPos", { x: screenX, y: screenY, zoom: cam.zoom });
    this.bus.emit("hud", {
      x: Math.round(this.pos.x),
      y: Math.round(this.pos.y),
      zone: matchedSlot?.name ?? zoneNameAt(this.activeMap(), this.pos.x, this.pos.y),
      areaId: self?.areaId ?? "open",
      seatId: self?.seatId ?? "",
      people: this.room.state.players.size,
      zoom: Number(this.cameras.main.zoom.toFixed(2)),
      others: [...this.others.values()].map((f) => ({
        x: Math.round(f.sprite.x),
        y: Math.round(f.sprite.y + 10),
      })),
    });
  }
}
