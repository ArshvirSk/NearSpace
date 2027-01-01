import type { SeatKind } from "./map";
import type { ObjectKind } from "./objects";
import type { Direction } from "./protocol";

export type CatalogCategory =
  "seating" | "tables" | "decor" | "plants" | "ground" | "rugs" | "activities" | "seasonal";

export interface CatalogColorOption {
  id: string;
  label: string;
  hex: string;
}

export interface CatalogSeatSpec {
  /** Offset in tiles from the placed object's top-left `(tx, ty)`. */
  dx: number;
  dy: number;
  facing: Direction;
  kind: SeatKind;
  /** Offset in tiles for the walkable approach tile. */
  approachDx: number;
  approachDy: number;
  /** Optional linked desk tile offset (for typing animation + monitor glow). */
  deskDx?: number;
  deskDy?: number;
}

export interface CatalogInteractionSpec {
  kind: ObjectKind;
  label: string;
  /** Offset in tiles from `(tx, ty)` for the interaction point (defaults to center of item). */
  dx?: number;
  dy?: number;
  approachDx?: number;
  approachDy?: number;
}

export interface CatalogItem {
  id: string;
  name: string;
  category: CatalogCategory;
  tags: string[];
  widthTiles: number;
  heightTiles: number;
  /** Which Tiled layer this item stamps into (or "object" for animated props/pets). */
  layer: "floor" | "decor" | "furniture" | "chairs" | "walls" | "object";
  /** True when the item blocks avatar movement. */
  collides: boolean;
  /** Only rotations that have real art in the tileset. */
  rotations: readonly Direction[];
  /** Only colour variants that have real art in the tileset. */
  colors: readonly CatalogColorOption[];
  /**
   * Returns a row-major `heightTiles × widthTiles` array of tile names from `assets/maps/tiles.json`
   * for the given rotation and colour. Empty for `layer === "object"` items (rendered via `props`/`pets`).
   */
  tileKeys: (rotation: Direction, colorId: string) => string[];
  /** Seats created when this item is placed on the floor. */
  seats?: (rotation: Direction) => CatalogSeatSpec[];
  /** Interactive object created when this item is placed on the floor. */
  interaction?: CatalogInteractionSpec;
}

const APPROACH_BY_DIR: Record<Direction, [number, number]> = {
  up: [0, 1],
  down: [0, -1],
  left: [1, 0],
  right: [-1, 0],
};

const CHAIR_MOD_TILE: Record<Direction, string> = {
  down: "CHAIR_MOD_D",
  up: "CHAIR_MOD_U",
  left: "CHAIR_MOD_L",
  right: "CHAIR_MOD_R",
};

const CHAIR_WOOD_TILE: Record<Direction, string> = {
  down: "CHAIR_WOOD_D",
  up: "CHAIR_WOOD_U",
  left: "CHAIR_WOOD_L",
  right: "CHAIR_WOOD_R",
};

const DIVIDER_TILE: Record<string, string> = {
  blue: "DIVIDER_BLUE",
  sage: "DIVIDER_SAGE",
  rust: "DIVIDER_RUST",
  gold: "DIVIDER_GOLD",
};

const FLOOR_TILE: Record<string, string> = {
  warm: "FLOOR_WARM_A",
  slate: "FLOOR_SLATE_A",
  studio: "FLOOR_STUDIO_A",
  cafe: "FLOOR_CAFE",
  meeting: "FLOOR_MEETING_WARM",
  focus: "FLOOR_FOCUS",
};

const RUG_TILE: Record<string, string> = {
  rust: "RUG_RUST_MM",
  green: "RUG_GREEN_MM",
  blue: "RUG_BLUE_MM",
  gold: "RUG_GOLD_MM",
};

/**
 * Single data-driven catalog of every placeable item in Nearspace.
 * Each item declares size, collision, seats, interactions, rotations, and colours backed by real art.
 */
export const CATALOG_ITEMS: readonly CatalogItem[] = [
  // ---------- Seating ----------
  {
    id: "chair_swivel",
    name: "Office Swivel Chair",
    category: "seating",
    tags: ["chair", "desk", "seat", "ergonomic"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "chairs",
    collides: false,
    rotations: ["up", "down", "left", "right"],
    colors: [{ id: "charcoal", label: "Charcoal", hex: "#374151" }],
    tileKeys: (rot) => [CHAIR_MOD_TILE[rot] ?? "CHAIR_MOD_U"],
    seats: (rot) => {
      const [adx, ady] = APPROACH_BY_DIR[rot];
      return [
        {
          dx: 0,
          dy: 0,
          facing: rot,
          kind: "desk",
          approachDx: adx,
          approachDy: ady,
          deskDx: rot === "left" ? -1 : rot === "right" ? 1 : 0,
          deskDy: rot === "up" ? -1 : rot === "down" ? 1 : 0,
        },
      ];
    },
  },
  {
    id: "chair_wood",
    name: "Wooden Lounge Chair",
    category: "seating",
    tags: ["chair", "wood", "meeting", "bistro", "seat"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "chairs",
    collides: false,
    rotations: ["up", "down", "left", "right"],
    colors: [{ id: "oak", label: "Warm Oak", hex: "#a46b3e" }],
    tileKeys: (rot) => [CHAIR_WOOD_TILE[rot] ?? "CHAIR_WOOD_D"],
    seats: (rot) => {
      const [adx, ady] = APPROACH_BY_DIR[rot];
      return [
        {
          dx: 0,
          dy: 0,
          facing: rot,
          kind: "meeting",
          approachDx: adx,
          approachDy: ady,
        },
      ];
    },
  },
  {
    id: "sofa_3seat",
    name: "3-Seat Sofa",
    category: "seating",
    tags: ["sofa", "couch", "lounge", "seat"],
    widthTiles: 3,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [
      { id: "rust", label: "Terracotta", hex: "#c26a3d" },
      { id: "sage", label: "Sage Green", hex: "#4f8064" },
    ],
    tileKeys: (_rot, color) =>
      color === "sage"
        ? ["SOFA_GREEN_L", "SOFA_GREEN_M", "SOFA_GREEN_R"]
        : ["SOFA_RUST_L", "SOFA_RUST_M", "SOFA_RUST_R"],
    seats: () => [
      { dx: 0, dy: 0, facing: "down", kind: "sofa", approachDx: 0, approachDy: 1 },
      { dx: 1, dy: 0, facing: "down", kind: "sofa", approachDx: 1, approachDy: 1 },
      { dx: 2, dy: 0, facing: "down", kind: "sofa", approachDx: 2, approachDy: 1 },
    ],
  },

  // ---------- Tables ----------
  {
    id: "desk_dual_monitor",
    name: "Dual-Monitor Desk",
    category: "tables",
    tags: ["desk", "computer", "engineering", "workstation"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "oak", label: "Warm Oak", hex: "#9b6f47" }],
    tileKeys: () => ["DESK_DUAL_MON"],
  },
  {
    id: "desk_tablet",
    name: "Design Studio Desk",
    category: "tables",
    tags: ["desk", "design", "tablet", "architect"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "oak", label: "Warm Oak", hex: "#9b6f47" }],
    tileKeys: () => ["DESK_TABLET"],
  },
  {
    id: "desk_team_cluster",
    name: "3-Seat Workstation Desk",
    category: "tables",
    tags: ["desk", "team", "laptop", "monitor"],
    widthTiles: 3,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "oak", label: "Warm Oak", hex: "#9b6f47" }],
    tileKeys: () => ["DESK_L_MON", "DESK_M_LAPTOP", "DESK_R_NOTE"],
  },
  {
    id: "table_communal",
    name: "Communal Dining Table",
    category: "tables",
    tags: ["table", "cafeteria", "dining", "long"],
    widthTiles: 3,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "oak", label: "Warm Oak", hex: "#9b6f47" }],
    tileKeys: () => ["DESK_PLAIN_L", "DESK_PLAIN_M", "DESK_PLAIN_R"],
  },
  {
    id: "table_reception",
    name: "Reception / Podium Desk",
    category: "tables",
    tags: ["desk", "reception", "podium", "front"],
    widthTiles: 3,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "oak", label: "Warm Oak", hex: "#9b6f47" }],
    tileKeys: () => ["DESK_FRONT_L", "DESK_FRONT_M", "DESK_FRONT_R"],
  },
  {
    id: "table_round",
    name: "Round Bistro Table",
    category: "tables",
    tags: ["table", "round", "coffee", "lounge"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "oak", label: "Warm Oak", hex: "#9b6f47" }],
    tileKeys: () => ["ROUND_TABLE"],
  },
  {
    id: "table_conference",
    name: "Conference Table (6-seat)",
    category: "tables",
    tags: ["table", "meeting", "conference"],
    widthTiles: 3,
    heightTiles: 2,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "oak", label: "Warm Oak", hex: "#9b6f47" }],
    tileKeys: () => ["MEET_TL", "MEET_TM", "MEET_TR", "MEET_BL", "MEET_BM", "MEET_BR"],
  },

  // ---------- Decor ----------
  {
    id: "bookshelf",
    name: "Bookshelf",
    category: "decor",
    tags: ["shelf", "books", "storage"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [
      { id: "books", label: "Books", hex: "#7c5433" },
      { id: "mugs", label: "Mug Rack", hex: "#5ea8a7" },
      { id: "cabinet", label: "Cabinet", hex: "#6b472a" },
    ],
    tileKeys: (_rot, color) =>
      color === "mugs" ? ["SHELF_M"] : color === "cabinet" ? ["SHELF_R"] : ["SHELF_L"],
  },
  {
    id: "lamp_floor",
    name: "Floor Lamp",
    category: "decor",
    tags: ["lamp", "light", "warm", "interactive"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "brass", label: "Warm Brass", hex: "#f5c26b" }],
    tileKeys: () => ["LAMP_STAND"],
    interaction: { kind: "lamp", label: "Floor lamp", approachDx: 0, approachDy: 1 },
  },
  {
    id: "divider_low",
    name: "Low Room Divider",
    category: "decor",
    tags: ["divider", "partition", "zone"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [
      { id: "blue", label: "Slate Blue", hex: "#5b7083" },
      { id: "sage", label: "Sage", hex: "#64806d" },
      { id: "rust", label: "Terracotta", hex: "#9e6248" },
      { id: "gold", label: "Ochre", hex: "#a88a50" },
    ],
    tileKeys: (_rot, color) => [DIVIDER_TILE[color] ?? "DIVIDER_BLUE"],
  },
  {
    id: "server_rack",
    name: "Server Rack",
    category: "decor",
    tags: ["server", "tech", "engineering"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "dark", label: "Matte Black", hex: "#1f2937" }],
    tileKeys: () => ["PROP_SERVER_RACK"],
  },
  {
    id: "easel_chart",
    name: "Studio Easel",
    category: "decor",
    tags: ["easel", "art", "design"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "oak", label: "Natural", hex: "#9b6f47" }],
    tileKeys: () => ["PROP_EASEL"],
  },
  {
    id: "kanban_board",
    name: "Kanban Noticeboard",
    category: "decor",
    tags: ["kanban", "board", "product", "notes"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "white", label: "White", hex: "#e5e7eb" }],
    tileKeys: () => ["PROP_KANBAN"],
  },

  // ---------- Plants ----------
  {
    id: "plant_tall",
    name: "Tall Potted Plant",
    category: "plants",
    tags: ["plant", "greenery", "pot"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "teal", label: "Teal Pot", hex: "#2f8f83" }],
    tileKeys: () => ["PLANT_A"],
  },
  {
    id: "plant_medium",
    name: "Medium Potted Plant",
    category: "plants",
    tags: ["plant", "greenery", "pot"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "teal", label: "Teal Pot", hex: "#2f8f83" }],
    tileKeys: () => ["PLANT_B"],
  },

  // ---------- Ground ----------
  {
    id: "floor_tile",
    name: "Floor Material",
    category: "ground",
    tags: ["floor", "tile", "ground"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "floor",
    collides: false,
    rotations: ["down"],
    colors: [
      { id: "warm", label: "Warm Sandstone", hex: "#dfd3be" },
      { id: "slate", label: "Cool Slate", hex: "#cfd6df" },
      { id: "studio", label: "Studio Plaster", hex: "#e5e3dc" },
      { id: "cafe", label: "Cafe Cream", hex: "#ece7dc" },
      { id: "meeting", label: "Terrazzo Grey", hex: "#d6dbe0" },
      { id: "focus", label: "Terrazzo Sage", hex: "#d4e0d8" },
    ],
    tileKeys: (_rot, color) => [FLOOR_TILE[color] ?? "FLOOR_WARM_A"],
  },

  // ---------- Rugs ----------
  {
    id: "rug_tile",
    name: "Woven Rug Tile",
    category: "rugs",
    tags: ["rug", "carpet", "zone"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "decor",
    collides: false,
    rotations: ["down"],
    colors: [
      { id: "rust", label: "Terracotta", hex: "#c26a3d" },
      { id: "green", label: "Sage", hex: "#6b937a" },
      { id: "blue", label: "Slate Blue", hex: "#647b96" },
      { id: "gold", label: "Oatmeal", hex: "#d2be96" },
    ],
    tileKeys: (_rot, color) => [RUG_TILE[color] ?? "RUG_GOLD_MM"],
  },

  // ---------- Activities ----------
  {
    id: "coffee_machine",
    name: "Espresso Counter",
    category: "activities",
    tags: ["coffee", "espresso", "cafeteria", "interactive"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "oak", label: "Oak Counter", hex: "#8a5a36" }],
    tileKeys: () => ["COUNTER_COFFEE"],
    interaction: {
      kind: "coffee_machine",
      label: "Espresso machine",
      approachDx: 0,
      approachDy: 1,
    },
  },
  {
    id: "water_cooler",
    name: "Water Cooler",
    category: "activities",
    tags: ["water", "drink", "cafeteria", "interactive"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "white", label: "Classic White", hex: "#e5e7eb" }],
    tileKeys: () => ["PROP_WATER_COOLER"],
    interaction: { kind: "water_cooler", label: "Water cooler", approachDx: 0, approachDy: 1 },
  },
  {
    id: "snack_counter",
    name: "Snack Counter",
    category: "activities",
    tags: ["snack", "food", "cafeteria", "interactive"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "furniture",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "oak", label: "Oak Counter", hex: "#8a5a36" }],
    tileKeys: () => ["COUNTER_PLATES"],
    interaction: { kind: "snack_shelf", label: "Snack counter", approachDx: 0, approachDy: 1 },
  },
  {
    id: "whiteboard_wall",
    name: "Wall Whiteboard",
    category: "activities",
    tags: ["whiteboard", "notes", "meeting", "interactive"],
    widthTiles: 2,
    heightTiles: 1,
    layer: "walls",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "white", label: "White", hex: "#f8fafc" }],
    tileKeys: () => ["WALL_WHITEBOARD_L", "WALL_WHITEBOARD_R"],
    interaction: {
      kind: "whiteboard",
      label: "Whiteboard",
      dx: 1,
      dy: 0.25,
      approachDx: 1,
      approachDy: 1.3,
    },
  },
  {
    id: "tv_lounge",
    name: "Lounge TV",
    category: "activities",
    tags: ["tv", "screen", "share", "interactive"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "object",
    collides: false,
    rotations: ["down"],
    colors: [{ id: "dark", label: "Charcoal", hex: "#1f2937" }],
    tileKeys: () => [],
    interaction: { kind: "tv", label: "Lounge TV", approachDx: 0, approachDy: 1 },
  },
  {
    id: "speaker_lounge",
    name: "Lounge Speaker",
    category: "activities",
    tags: ["speaker", "music", "audio", "interactive"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "object",
    collides: false,
    rotations: ["down"],
    colors: [{ id: "walnut", label: "Walnut", hex: "#7a5436" }],
    tileKeys: () => [],
    interaction: { kind: "speaker", label: "Lounge Speaker", approachDx: 0, approachDy: 1 },
  },
  {
    id: "arcade_cabinet",
    name: "Arcade Cabinet",
    category: "activities",
    tags: ["arcade", "game", "fun", "interactive"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "object",
    collides: true,
    rotations: ["down"],
    colors: [{ id: "neon", label: "Neon Indigo", hex: "#4f46e5" }],
    tileKeys: () => [],
    interaction: { kind: "arcade", label: "Arcade Corner", approachDx: 1, approachDy: 0 },
  },
  {
    id: "celebration_gong",
    name: "Celebration Gong",
    category: "activities",
    tags: ["gong", "celebrate", "confetti", "interactive"],
    widthTiles: 1,
    heightTiles: 1,
    layer: "object",
    collides: false,
    rotations: ["down"],
    colors: [{ id: "brass", label: "Polished Brass", hex: "#d97706" }],
    tileKeys: () => [],
    interaction: { kind: "gong", label: "Celebration Gong", approachDx: 0, approachDy: 1 },
  },
];

export const CATALOG_BY_ID: Readonly<Record<string, CatalogItem>> = Object.fromEntries(
  CATALOG_ITEMS.map((item) => [item.id, item]),
);

export function getCatalogItem(id: string): CatalogItem | undefined {
  return CATALOG_BY_ID[id];
}
