import type {
  Direction,
  FloorData,
  FloorTheme,
  ObjectKind,
  OfficeConfigPayload,
  Vec2,
} from "@nearspace/shared";

/** A tiny typed event bus. Phaser and React talk only through this, never by importing each other. */
export type Handler<T> = (payload: T) => void;

export interface Bus<E extends object> {
  on<K extends keyof E>(event: K, handler: Handler<E[K]>): () => void;
  emit<K extends keyof E>(event: K, payload: E[K]): void;
}

export function createBus<E extends object>(): Bus<E> {
  const handlers = new Map<keyof E, Set<Handler<never>>>();
  return {
    on(event, handler) {
      const set = handlers.get(event) ?? new Set();
      set.add(handler as Handler<never>);
      handlers.set(event, set);
      return () => set.delete(handler as Handler<never>);
    },
    emit(event, payload) {
      handlers.get(event)?.forEach((h) => (h as Handler<typeof payload>)(payload));
    },
  };
}

/** What the game tells the UI, a few times per second. */
export interface HudInfo {
  x: number;
  y: number;
  zone: string;
  areaId: string;
  seatId: string;
  people: number;
  zoom?: number;
  /** Where the other avatars are drawn, for the HUD and tests. */
  others: { x: number; y: number }[];
}

export type MapContextTarget =
  | { kind: "floor"; x: number; y: number; walkable: boolean }
  | {
      kind: "person";
      sessionId: string;
      name: string;
      x: number;
      y: number;
      areaId: string;
      status: string;
    }
  | {
      kind: "seat";
      seatId: string;
      x: number;
      y: number;
      approachX: number;
      approachY: number;
      occupantSessionId: string | null;
      occupantName: string | null;
      isSelf: boolean;
    }
  | {
      kind: "door";
      slotId: string;
      slotName: string;
      x: number;
      y: number;
      canEnter: boolean;
      reason?: string;
    }
  | {
      kind: "object";
      objectId: string;
      objectKind: ObjectKind;
      label: string;
      x: number;
      y: number;
      approachX: number;
      approachY: number;
      lockedByName: string | null;
      toggled: boolean;
    };

export interface MapContextMenuPayload {
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  target: MapContextTarget;
}

export interface SpotlightSettings {
  enabled: boolean;
  /** Dimming opacity outside the spotlight (0.15 to 0.70). */
  strength: number;
}

export interface GameEvents {
  hud: HudInfo;
  /** The server closed our connection or the reconnect window expired. */
  disconnected: { code?: number };
  /** Fired after Colyseus reconnects so Phaser re-syncs position from authoritative state. */
  reconnected: undefined;
  /** Switch office floor material theme live. */
  setFloorTheme: FloorTheme;
  /** Adjust camera zoom (+delta, -delta, or "fit"). */
  setZoom: number | "fit";
  /** Center camera on self avatar with a locator ripple. */
  findMe: undefined;
  /** Update visual-only spotlight overlay settings. */
  setSpotlight: SpotlightSettings;
  /** Walk avatar toward a world position using A* pathfinding (never bypasses closed doors). */
  walkTo: Vec2;
  /** Walk to a specific seat and claim it atomically. */
  claimSeat: string;
  /** Stand up from current seat. */
  leaveSeat: undefined;
  /** Walk to an interactive object and trigger an action. */
  interactObject: { objectId: string; action: string };
  /** Open the shared whiteboard UI for a specific board. */
  openWhiteboard: { objectId: string; label: string };
  /** Open the Lounge TV viewer for the active screen share. */
  openTv: { objectId: string; label: string };
  /** Open the two-player Arcade mini-game modal. */
  openArcade: { objectId: string; label: string };
  /** Toggle sound effects & proximity speaker mute. */
  setSfxMuted: boolean;
  /** Custom right-click context menu on the map canvas. */
  mapContextMenu: MapContextMenuPayload;
  /** Live update of teams and template slot overrides from server. */
  officeConfig: OfficeConfigPayload;
  /** Temporary door pass granted by an insider admitting a knock. */
  admitSlot: string;
  /** Fired when user clicks a closed restricted area so HUD can offer Knock. */
  restrictedSlotClicked: { slotId: string; slotName: string };
  /** Toggle Manage Office click-to-select mode on the live map. */
  setManageMode: boolean;
  /** Fired when owner clicks an area on the live map while Manage Office is open. */
  slotClicked: { slotId: string };
  /** Fired when user clicks another person's avatar on the map. */
  personClicked: {
    sessionId: string;
    name: string;
    x: number;
    y: number;
    areaId: string;
    status: string;
  };
  /** Start or stop following another player (null stops following). */
  followPerson: string | null;
  /** Fired when following ends (manual move, person left, or person entered a restricted room). */
  followStopped: {
    reason: "manual" | "restricted" | "left";
    slotId?: string;
    slotName?: string;
  };
  /** Hide/show the local pixel avatar sprite when camera-bubble mode is active. */
  setHideSelfSprite: boolean;
  /** Local avatar's projected position in canvas pixels, for rendering the camera bubble. */
  selfScreenPos: { x: number; y: number; zoom: number };
  /** Sync Floor Editor state (active, draft, tool, selected items) from React to Phaser. */
  setFloorEditor: {
    active: boolean;
    draft: FloorData | null;
    tool: "select" | "place" | "paint_floor" | "draw_wall" | "erase_wall" | "place_prefab";
    catalogId: string | null;
    rotation: Direction;
    color: string;
    selectedIds: string[];
    floorBrushKey?: string;
    wallBrushKind?: "glass" | "solid";
    prefabId?: string | null;
  };
  /** Emitted by Phaser when the user places, moves, or selects objects in the draft. */
  floorEditorDraftChange: {
    draft: FloorData;
    selectedIds: string[];
    mutated: boolean;
  };
}

export type GameBus = Bus<GameEvents>;
