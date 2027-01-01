// Builds the hand-designed 48×32 (1536×1024 px) Company Floor Tiled map (up to 30 people)
// AND renders its real pixel-accurate preview PNG directly from office-tiles-v2.png.
//
// Composition (same v3.1 rules as Studio):
//   - Walls & rooms first (outer walls + daylight windows + glass Meeting Rooms A & B on NE)
//   - Reception (south-center) leads into a Central Social Hub (center), with DEMO_BOT clear in between
//   - Four team neighbourhoods (Engineering NW, Design N, Product W, Operations SW) around the center
//   - Meeting rooms A & B (NE), Focus Zone (E), Cafeteria (E), and Fireside Lounge (SE)
//   - Corridors 2–3 tiles wide; no unused patch larger than 4×4 tiles
//   - Areas defined by walls, partitions, shelves, rugs, and floor material (no flat coloured boxes)
//   - Every area has matching furniture; every chair faces a desk or table.
//
// Run: node packages/shared/scripts/build-map-company.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSeatsObjectGroup } from "./seats-helper.mjs";
import { buildObjectsObjectGroup } from "./objects-helper.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const TILES_META = JSON.parse(readFileSync(resolve(here, "../maps/tiles.json"), "utf8"));
const TILES_PNG = resolve(here, "../../apps/web/public/assets/office-tiles.png");
const MAP_OUT = resolve(here, "../maps/company.json");
const PREVIEW_OUT = resolve(here, "../../apps/web/public/assets/map-preview-company.png");

const T = TILES_META.tileSize; // 32
const W = 48;
const H = 32;
const IDX = TILES_META.index;
const TILE_COUNT = Object.keys(IDX).length;
const gid = (name) => {
  if (IDX[name] === undefined) throw new Error(`Unknown v2 tile: ${name}`);
  return IDX[name] + 1;
};

function buildCompanyMap() {
  const floor = new Array(W * H).fill(0);
  const decor = new Array(W * H).fill(0);
  const walls = new Array(W * H).fill(0);
  const furniture = new Array(W * H).fill(0);
  const chairs = new Array(W * H).fill(0);

  const at = (x, y) => y * W + x;
  const set = (arr, x, y, name) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    arr[at(x, y)] = name ? gid(name) : 0;
  };
  const fill = (arr, x0, y0, x1, y1, name) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) set(arr, x, y, name);
    }
  };
  const rug = (x0, y0, x1, y1, prefix) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const isTop = y === y0;
        const isBottom = y === y1;
        const isLeft = x === x0;
        const isRight = x === x1;
        const name = isTop
          ? isLeft
            ? `${prefix}_L`
            : isRight
              ? `${prefix}_R`
              : `${prefix}_M`
          : isBottom
            ? isLeft
              ? `${prefix}_BL`
              : isRight
                ? `${prefix}_BR`
                : `${prefix}_BM`
            : isLeft
              ? `${prefix}_ML`
              : isRight
                ? `${prefix}_MR`
                : `${prefix}_MM`;
        set(decor, x, y, name);
      }
    }
  };

  // ---------- 1. Floor materials (define spaces cleanly — zero flat coloured boxes) ----------
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      set(floor, x, y, (x + y) % 2 === 0 ? "FLOOR_WARM_A" : "FLOOR_WARM_B");
    }
  }
  // Meeting Room A & B: pale acoustic carpet
  fill(floor, 30, 1, 36, 8, "FLOOR_MEETING_WARM");
  set(floor, 32, 9, "FLOOR_MEETING_WARM");
  set(floor, 33, 9, "FLOOR_MEETING_WARM");
  fill(floor, 38, 1, 46, 8, "FLOOR_MEETING_WARM");
  set(floor, 41, 9, "FLOOR_MEETING_WARM");
  set(floor, 42, 9, "FLOOR_MEETING_WARM");
  // Focus Zone: calm muted acoustic floor
  fill(floor, 30, 13, 36, 21, "FLOOR_FOCUS");
  // Cafeteria: warm terrazzo tile
  fill(floor, 38, 13, 46, 22, "FLOOR_CAFE");

  // ---------- 2. Outer Walls & Glass Meeting Rooms ----------
  for (let x = 0; x < W; x++) {
    let topName = "WALL_SOLID";
    if ([3, 7, 11, 17, 21, 25, 30, 35, 39, 45].includes(x)) topName = "WALL_WINDOW";
    else if (x === 5 || x === 19 || x === 27) topName = "WALL_ART_A";
    else if (x === 9 || x === 15 || x === 23) topName = "WALL_ART_B";
    else if (x === 32 || x === 41) topName = "WALL_WHITEBOARD_L";
    else if (x === 33 || x === 42) topName = "WALL_WHITEBOARD_R";
    set(walls, x, 0, topName);
    if (x > 0 && x < W - 1) set(decor, x, 1, "SHADOW_WALL");

    // South wall with 3-tile entrance gap at x = 22..24
    if (x < 22 || x > 24) set(walls, x, H - 1, "WALL_CAP");
  }
  for (let y = 1; y < H - 1; y++) {
    set(walls, 0, y, "WALL_CAP");
    set(walls, W - 1, y, "WALL_CAP");
  }
  fill(decor, 22, 30, 24, 31, "WELCOME_MAT");

  // Glass walls for Meeting Room A (30..36, 1..8) and Meeting Room B (38..46, 1..8)
  for (let y = 1; y <= 9; y++) {
    set(walls, 29, y, "GLASS_V");
    set(walls, 37, y, "GLASS_V");
  }
  for (let x = 29; x <= 46; x++) {
    if (x === 32 || x === 33 || x === 41 || x === 42) continue;
    set(walls, x, 9, "GLASS_H");
  }

  // ---------- 3. Furniture (every area has matching furniture; every chair faces a desk/table) ----------

  // Meeting Room A (NE, 6 seats)
  set(furniture, 32, 4, "MEET_TL");
  set(furniture, 33, 4, "MEET_TM");
  set(furniture, 34, 4, "MEET_TR");
  set(furniture, 32, 5, "MEET_BL");
  set(furniture, 33, 5, "MEET_BM");
  set(furniture, 34, 5, "MEET_BR");
  for (const cx of [32, 33, 34]) {
    set(chairs, cx, 3, "CHAIR_WOOD_D");
    set(chairs, cx, 6, "CHAIR_WOOD_U");
  }
  set(furniture, 30, 1, "PLANT_A");
  set(furniture, 36, 1, "PLANT_B");
  set(furniture, 30, 7, "LAMP_STAND");
  set(furniture, 36, 7, "SHELF_L");

  // Meeting Room B (NE, 10 seats)
  set(furniture, 40, 4, "MEET_TL");
  set(furniture, 41, 4, "MEET_TM");
  set(furniture, 42, 4, "MEET_TM");
  set(furniture, 43, 4, "MEET_TM");
  set(furniture, 44, 4, "MEET_TR");
  set(furniture, 40, 5, "MEET_BL");
  set(furniture, 41, 5, "MEET_BM");
  set(furniture, 42, 5, "MEET_BM");
  set(furniture, 43, 5, "MEET_BM");
  set(furniture, 44, 5, "MEET_BR");
  for (const cx of [40, 41, 42, 43, 44]) {
    set(chairs, cx, 3, "CHAIR_WOOD_D");
    set(chairs, cx, 6, "CHAIR_WOOD_U");
  }
  set(furniture, 38, 1, "PLANT_A");
  set(furniture, 46, 1, "PLANT_B");
  set(furniture, 38, 7, "LAMP_STAND");
  set(furniture, 46, 7, "SHELF_R");

  // Team 1: Engineering (NW, x=1..13, y=1..12) — 12 seats in 4 pods, server racks, shelves, kanban
  rug(2, 3, 12, 10, "RUG_GREEN");
  set(furniture, 1, 1, "PLANT_A");
  set(furniture, 2, 1, "PROP_SERVER_RACK");
  set(furniture, 3, 1, "PROP_SERVER_RACK");
  set(furniture, 5, 1, "SHELF_L");
  set(furniture, 6, 1, "SHELF_R");
  set(furniture, 10, 1, "PROP_KANBAN");
  set(furniture, 12, 1, "PLANT_B");
  // West pod rows
  set(furniture, 2, 4, "DESK_DUAL_MON");
  set(furniture, 3, 4, "DESK_L_MON");
  set(furniture, 4, 4, "DESK_M_LAPTOP");
  set(furniture, 5, 4, "DESK_DUAL_MON");
  for (const cx of [2, 3, 4, 5]) set(chairs, cx, 5, "CHAIR_MOD_U");
  set(furniture, 2, 8, "DESK_DUAL_MON");
  set(furniture, 3, 8, "DESK_M_LAPTOP");
  set(furniture, 4, 8, "DESK_L_MON");
  set(furniture, 5, 8, "DESK_R_NOTE");
  for (const cx of [2, 3, 4, 5]) set(chairs, cx, 9, "CHAIR_MOD_U");
  // East pod rows
  set(furniture, 8, 4, "DESK_DUAL_MON");
  set(furniture, 9, 4, "DESK_L_MON");
  set(furniture, 10, 4, "DESK_M_LAPTOP");
  set(furniture, 11, 4, "DESK_DUAL_MON");
  for (const cx of [8, 9, 10, 11]) set(chairs, cx, 5, "CHAIR_MOD_U");
  set(furniture, 8, 8, "DESK_L_MON");
  set(furniture, 9, 8, "DESK_M_LAPTOP");
  set(furniture, 10, 8, "DESK_DUAL_MON");
  set(furniture, 11, 8, "DESK_R_NOTE");
  for (const cx of [8, 9, 10, 11]) set(chairs, cx, 9, "CHAIR_MOD_U");
  set(furniture, 1, 10, "LAMP_STAND");
  set(furniture, 12, 10, "LAMP_STAND");
  fill(furniture, 1, 12, 5, 12, "DIVIDER_BLUE");
  fill(furniture, 9, 12, 13, 12, "DIVIDER_BLUE");

  // Team 2: Design (N, x=15..27, y=1..11) — 10 creative tablet workstations, easels, shelves
  rug(16, 3, 26, 9, "RUG_RUST");
  set(furniture, 15, 1, "PLANT_B");
  set(furniture, 16, 1, "PROP_EASEL");
  set(furniture, 19, 1, "SHELF_L");
  set(furniture, 20, 1, "SHELF_M");
  set(furniture, 23, 1, "SHELF_R");
  set(furniture, 26, 1, "PROP_EASEL");
  set(furniture, 27, 1, "PLANT_A");
  // West creative pod
  set(furniture, 17, 4, "DESK_TABLET");
  set(furniture, 18, 4, "DESK_R_NOTE");
  set(furniture, 19, 4, "DESK_TABLET");
  for (const cx of [17, 18, 19]) set(chairs, cx, 5, "CHAIR_MOD_U");
  set(furniture, 17, 7, "DESK_TABLET");
  set(furniture, 18, 7, "DESK_M_LAPTOP");
  set(furniture, 19, 7, "DESK_TABLET");
  for (const cx of [17, 18, 19]) set(chairs, cx, 8, "CHAIR_MOD_U");
  // East creative pod
  set(furniture, 23, 4, "DESK_TABLET");
  set(furniture, 24, 4, "DESK_M_LAPTOP");
  set(furniture, 25, 4, "DESK_TABLET");
  for (const cx of [23, 24, 25]) set(chairs, cx, 5, "CHAIR_MOD_U");
  set(furniture, 23, 7, "DESK_TABLET");
  set(furniture, 24, 7, "DESK_R_NOTE");
  set(furniture, 25, 7, "DESK_TABLET");
  for (const cx of [23, 24, 25]) set(chairs, cx, 8, "CHAIR_MOD_U");
  set(furniture, 16, 9, "LAMP_STAND");
  set(furniture, 26, 9, "LAMP_STAND");
  fill(furniture, 15, 11, 19, 11, "DIVIDER_RUST");
  fill(furniture, 23, 11, 27, 11, "DIVIDER_RUST");

  // Central Social Hub (x=16..27, y=14..20) — fills the central atrium between Design & Reception!
  // Keeps y=12..13 and y=21..22 open 2-tile corridors (and DEMO_BOT at 23.5, 22 completely clear).
  rug(17, 15, 26, 19, "RUG_GOLD");
  set(furniture, 17, 15, "PLANT_A");
  set(furniture, 26, 15, "LAMP_STAND");
  set(furniture, 17, 19, "LAMP_STAND");
  set(furniture, 26, 19, "PLANT_B");
  // North sofa facing down, south sofa facing up, round coffee table + armchairs facing table
  set(furniture, 20, 15, "SOFA_RUST_L");
  set(furniture, 21, 15, "SOFA_RUST_M");
  set(furniture, 22, 15, "SOFA_RUST_R");
  set(furniture, 21, 17, "ROUND_TABLE");
  set(chairs, 20, 17, "CHAIR_WOOD_R");
  set(chairs, 22, 17, "CHAIR_WOOD_L");
  set(furniture, 20, 19, "SOFA_GREEN_L");
  set(furniture, 21, 19, "SOFA_GREEN_M");
  set(furniture, 22, 19, "SOFA_GREEN_R");
  // Side casual chat table
  set(furniture, 24, 17, "ROUND_TABLE");
  set(chairs, 25, 17, "CHAIR_WOOD_L");

  // Team 3: Product (W, x=1..13, y=16..23) — 6 workstations + collab table + kanban
  rug(2, 17, 12, 22, "RUG_BLUE");
  fill(furniture, 1, 16, 5, 16, "DIVIDER_BLUE");
  fill(furniture, 9, 16, 13, 16, "DIVIDER_BLUE");
  set(furniture, 2, 17, "PROP_KANBAN");
  set(furniture, 11, 17, "SHELF_L");
  set(furniture, 12, 17, "SHELF_R");
  set(furniture, 3, 18, "DESK_L_MON");
  set(furniture, 4, 18, "DESK_M_LAPTOP");
  set(furniture, 5, 18, "DESK_R_NOTE");
  for (const cx of [3, 4, 5]) set(chairs, cx, 19, "CHAIR_MOD_U");
  set(furniture, 8, 18, "DESK_DUAL_MON");
  set(furniture, 9, 18, "DESK_M_LAPTOP");
  set(furniture, 10, 18, "DESK_R_NOTE");
  for (const cx of [8, 9, 10]) set(chairs, cx, 19, "CHAIR_MOD_U");
  set(furniture, 5, 21, "ROUND_TABLE");
  set(chairs, 4, 21, "CHAIR_WOOD_R");
  set(chairs, 6, 21, "CHAIR_WOOD_L");
  set(furniture, 1, 22, "PLANT_A");
  set(furniture, 12, 22, "LAMP_STAND");

  // Team 4: Operations (SW, x=1..13, y=25..30) — 4 workstations + ops table + water cooler + shelves
  rug(2, 26, 12, 29, "RUG_GOLD");
  fill(furniture, 1, 25, 5, 25, "DIVIDER_GOLD");
  fill(furniture, 9, 25, 13, 25, "DIVIDER_GOLD");
  set(furniture, 1, 26, "PROP_WATER_COOLER");
  set(furniture, 11, 26, "SHELF_L");
  set(furniture, 12, 26, "SHELF_R");
  set(furniture, 3, 27, "DESK_L_MON");
  set(furniture, 4, 27, "DESK_M_LAPTOP");
  set(furniture, 5, 27, "DESK_L_MON");
  set(furniture, 6, 27, "DESK_R_NOTE");
  for (const cx of [3, 4, 5, 6]) set(chairs, cx, 28, "CHAIR_MOD_U");
  set(furniture, 9, 28, "ROUND_TABLE");
  set(chairs, 8, 28, "CHAIR_WOOD_R");
  set(chairs, 10, 28, "CHAIR_WOOD_L");
  set(furniture, 1, 29, "PLANT_B");
  set(furniture, 12, 29, "LAMP_STAND");

  // Focus Zone (E, x=30..36, y=13..21) — 4 quiet study carrels, low sage dividers, bookshelves
  fill(furniture, 30, 13, 31, 13, "DIVIDER_SAGE");
  fill(furniture, 35, 13, 36, 13, "DIVIDER_SAGE");
  set(furniture, 30, 14, "PLANT_A");
  set(furniture, 36, 14, "LAMP_STAND");
  set(furniture, 31, 15, "DESK_DUAL_MON");
  set(chairs, 31, 16, "CHAIR_MOD_U");
  set(furniture, 33, 15, "SHELF_M");
  set(furniture, 35, 15, "DESK_TABLET");
  set(chairs, 35, 16, "CHAIR_MOD_U");
  set(furniture, 31, 19, "DESK_TABLET");
  set(chairs, 31, 20, "CHAIR_MOD_U");
  set(furniture, 33, 19, "SHELF_L");
  set(furniture, 35, 19, "DESK_DUAL_MON");
  set(chairs, 35, 20, "CHAIR_MOD_U");
  set(furniture, 30, 21, "LAMP_STAND");
  set(furniture, 36, 21, "PLANT_B");

  // Cafeteria (E, x=38..46, y=13..22) — espresso bar, sink, water cooler, 3 bistro tables
  set(furniture, 38, 13, "PROP_WATER_COOLER");
  set(furniture, 39, 13, "COUNTER_COFFEE");
  set(furniture, 40, 13, "COUNTER_L");
  set(furniture, 41, 13, "COUNTER_SINK");
  set(furniture, 42, 13, "COUNTER_PLATES");
  set(furniture, 43, 13, "COUNTER_M");
  set(furniture, 44, 13, "COUNTER_BOTTLES");
  set(furniture, 45, 13, "COUNTER_COFFEE");
  set(furniture, 46, 13, "PLANT_A");
  // 2 bistro tables + 3-tile communal dining table + east-wall cabinet
  set(furniture, 40, 16, "ROUND_TABLE");
  set(chairs, 39, 16, "CHAIR_WOOD_R");
  set(chairs, 41, 16, "CHAIR_WOOD_L");
  set(furniture, 44, 16, "ROUND_TABLE");
  set(chairs, 43, 16, "CHAIR_WOOD_R");
  set(chairs, 45, 16, "CHAIR_WOOD_L");
  set(furniture, 41, 20, "DESK_PLAIN_L");
  set(furniture, 42, 20, "DESK_PLAIN_M");
  set(furniture, 43, 20, "DESK_PLAIN_R");
  for (const cx of [41, 42, 43]) {
    set(chairs, cx, 19, "CHAIR_WOOD_D");
    set(chairs, cx, 21, "CHAIR_WOOD_U");
  }
  set(furniture, 46, 16, "SHELF_R");
  set(furniture, 46, 18, "PLANT_A");
  set(furniture, 38, 21, "PLANT_B");
  set(furniture, 46, 21, "LAMP_STAND");

  // Lounge (SE, x=30..46, y=24..30) — two cozy seating circles with opposing sofas & reading nook
  rug(31, 25, 38, 29, "RUG_RUST");
  rug(40, 25, 45, 29, "RUG_GREEN");
  set(furniture, 30, 25, "SHELF_L");
  set(furniture, 46, 25, "SHELF_R");
  set(furniture, 33, 25, "SOFA_RUST_L");
  set(furniture, 34, 25, "SOFA_RUST_M");
  set(furniture, 35, 25, "SOFA_RUST_R");
  set(furniture, 34, 27, "ROUND_TABLE");
  set(chairs, 33, 27, "CHAIR_WOOD_R");
  set(chairs, 35, 27, "CHAIR_WOOD_L");
  set(furniture, 33, 29, "SOFA_GREEN_L");
  set(furniture, 34, 29, "SOFA_GREEN_M");
  set(furniture, 35, 29, "SOFA_GREEN_R");
  set(furniture, 31, 29, "LAMP_STAND");
  // East reading nook
  set(furniture, 42, 27, "ROUND_TABLE");
  set(chairs, 41, 27, "CHAIR_WOOD_R");
  set(chairs, 43, 27, "CHAIR_WOOD_L");
  set(furniture, 41, 29, "SOFA_RUST_L");
  set(furniture, 42, 29, "SOFA_RUST_M");
  set(furniture, 43, 29, "SOFA_RUST_R");
  set(furniture, 45, 25, "LAMP_STAND");
  set(furniture, 30, 30, "PLANT_A");
  set(furniture, 46, 30, "PLANT_B");

  // Reception (S-center, x=15..27, y=23..30) — reception desk, welcome rug, waiting sofa & nooks
  rug(21, 27, 24, 29, "RUG_GOLD");
  set(furniture, 19, 25, "DESK_FRONT_L");
  set(furniture, 20, 25, "DESK_FRONT_M");
  set(furniture, 21, 25, "DESK_FRONT_R");
  set(chairs, 20, 24, "CHAIR_MOD_D");
  set(furniture, 18, 25, "PLANT_A");
  set(furniture, 22, 25, "PLANT_B");
  // Visitor waiting nooks & sofa flanking entrance
  set(furniture, 16, 27, "ROUND_TABLE");
  set(chairs, 15, 27, "CHAIR_WOOD_R");
  set(chairs, 17, 27, "CHAIR_WOOD_L");
  set(furniture, 15, 29, "SOFA_GREEN_L");
  set(furniture, 16, 29, "SOFA_GREEN_M");
  set(furniture, 17, 29, "SOFA_GREEN_R");
  set(furniture, 26, 27, "ROUND_TABLE");
  set(chairs, 25, 27, "CHAIR_WOOD_R");
  set(chairs, 27, 27, "CHAIR_WOOD_L");
  set(furniture, 14, 29, "LAMP_STAND");
  set(furniture, 27, 29, "PLANT_A");

  // Corridor accents (keeps all main walkways 2–3+ tiles wide)
  set(furniture, 14, 11, "PLANT_A");
  set(furniture, 28, 11, "PROP_KANBAN");
  set(furniture, 28, 22, "PLANT_B");

  const tileLayer = (id, name, data) => ({
    id,
    name,
    type: "tilelayer",
    width: W,
    height: H,
    opacity: 1,
    visible: true,
    x: 0,
    y: 0,
    data,
  });

  const rectObj = (id, name, x0, y0, x1, y1, props) => ({
    id,
    name,
    type: "",
    x: x0 * T,
    y: y0 * T,
    width: (x1 - x0 + 1) * T,
    height: (y1 - y0 + 1) * T,
    rotation: 0,
    visible: true,
    properties: Object.entries(props).map(([k, v]) => ({
      name: k,
      type: typeof v === "boolean" ? "bool" : "string",
      value: v,
    })),
  });

  const areaObjects = [
    rectObj(1, "Meeting room A", 30, 1, 36, 8, {
      areaId: "room-a",
      private: true,
      spaceType: "meeting_small",
      accent: "#1d4ed8",
    }),
    rectObj(2, "Meeting room B", 38, 1, 46, 8, {
      areaId: "room-b",
      private: true,
      spaceType: "meeting_large",
      accent: "#1d4ed8",
    }),
    rectObj(3, "Engineering", 1, 1, 13, 12, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#2f6fed",
    }),
    rectObj(4, "Design", 15, 1, 27, 11, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#c66527",
    }),
    rectObj(5, "Product", 1, 16, 13, 23, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#3d5d82",
    }),
    rectObj(6, "Operations", 1, 25, 13, 30, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#947738",
    }),
    rectObj(7, "Central Lounge", 16, 14, 27, 20, {
      areaId: "open",
      private: false,
      spaceType: "lounge",
      accent: "#947738",
    }),
    rectObj(8, "Focus Zone", 30, 13, 36, 21, {
      areaId: "open",
      private: false,
      spaceType: "focus",
      accent: "#409c62",
    }),
    rectObj(9, "Cafeteria", 38, 13, 46, 22, {
      areaId: "open",
      private: false,
      spaceType: "cafeteria",
      accent: "#947738",
    }),
    rectObj(10, "Lounge", 30, 24, 46, 30, {
      areaId: "open",
      private: false,
      spaceType: "lounge",
      accent: "#c66527",
    }),
    rectObj(11, "Reception", 15, 23, 27, 30, {
      areaId: "open",
      private: false,
      spaceType: "reception",
      accent: "#5b4128",
    }),
  ];

  return {
    compressionlevel: -1,
    height: H,
    width: W,
    infinite: false,
    orientation: "orthogonal",
    renderorder: "right-down",
    tiledversion: "1.11.0",
    tileheight: T,
    tilewidth: T,
    type: "map",
    version: "1.10",
    nextlayerid: 11,
    nextobjectid: 16,
    tilesets: [
      {
        firstgid: 1,
        name: "office-v2",
        tilewidth: T,
        tileheight: T,
        tilecount: TILE_COUNT,
        columns: TILES_META.cols,
        image: "../../apps/web/public/assets/office-tiles.png",
        imagewidth: TILES_META.cols * T,
        imageheight: TILES_META.rows * T,
      },
    ],
    layers: [
      tileLayer(1, "floor", floor),
      tileLayer(2, "decor", decor),
      tileLayer(3, "walls", walls),
      tileLayer(4, "furniture", furniture),
      tileLayer(5, "chairs", chairs),
      {
        id: 6,
        name: "areas",
        type: "objectgroup",
        draworder: "topdown",
        opacity: 1,
        visible: true,
        x: 0,
        y: 0,
        objects: areaObjects,
      },
      {
        id: 7,
        name: "doors",
        type: "objectgroup",
        draworder: "topdown",
        opacity: 1,
        visible: true,
        x: 0,
        y: 0,
        objects: [
          rectObj(12, "Room A door", 32, 9, 33, 9, { areaId: "room-a" }),
          rectObj(13, "Room B door", 41, 9, 42, 9, { areaId: "room-b" }),
        ],
      },
      {
        id: 8,
        name: "spawn",
        type: "objectgroup",
        draworder: "topdown",
        opacity: 1,
        visible: true,
        x: 0,
        y: 0,
        objects: [
          {
            id: 14,
            name: "spawn",
            type: "",
            x: 23.5 * T,
            y: 27.5 * T,
            width: 0,
            height: 0,
            point: true,
            rotation: 0,
            visible: true,
          },
        ],
      },
      buildSeatsObjectGroup({ W, H, T, IDX, chairs, furniture, walls, areas: areaObjects }),
      buildObjectsObjectGroup({
        W,
        H,
        T,
        IDX,
        furniture,
        walls,
        areas: areaObjects,
        petTile: { tx: 19, ty: 17 },
        extras: [
          {
            id: "tv-lounge",
            kind: "tv",
            label: "Lounge TV",
            tx: 21,
            ty: 14,
            approach: { tx: 21, ty: 14 },
          },
          {
            id: "speaker-lounge",
            kind: "speaker",
            label: "Lounge Speaker",
            tx: 25,
            ty: 15,
            approach: { tx: 25, ty: 16 },
          },
          {
            id: "arcade-lounge",
            kind: "arcade",
            label: "Arcade Corner",
            tx: 31,
            ty: 27,
            approach: { tx: 32, ty: 27 },
          },
          {
            id: "gong-reception",
            kind: "gong",
            label: "Celebration Gong",
            tx: 23,
            ty: 25,
            approach: { tx: 23, ty: 26 },
          },
          {
            id: "pet-biscuit",
            kind: "pet",
            label: "Biscuit (Office Corgi)",
            tx: 34,
            ty: 27,
            approach: { tx: 34, ty: 27 },
          },
          {
            id: "pet-clover",
            kind: "pet",
            label: "Clover (Office Bunny)",
            tx: 14,
            ty: 11,
            approach: { tx: 14, ty: 11 },
          },
          {
            id: "pet-rusty",
            kind: "pet",
            label: "Rusty (Office Fox)",
            tx: 27,
            ty: 17,
            approach: { tx: 27, ty: 17 },
          },
        ],
      }),
    ],
  };
}

// ---------- PNG decoder/encoder for rendering real map preview PNG ----------
function decodePng(buf) {
  let off = 8,
    w = 0,
    h = 0,
    ct = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString("ascii");
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      ct = data[9];
    } else if (type === "IDAT") idat.push(data);
    off += 12 + len;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 0;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(w * h * 4);
  const prev = Buffer.alloc(stride);
  const cur = Buffer.alloc(stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a),
      pb = Math.abs(p - b),
      pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  let pos = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[pos++];
    for (let x = 0; x < stride; x++) {
      const r = raw[pos++];
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      if (f === 1) cur[x] = (r + a) & 255;
      else if (f === 2) cur[x] = (r + b) & 255;
      else if (f === 3) cur[x] = (r + ((a + b) >> 1)) & 255;
      else if (f === 4) cur[x] = (r + paeth(a, b, c)) & 255;
      else cur[x] = r;
    }
    for (let x = 0; x < w; x++) {
      const di = (y * w + x) * 4;
      const si = x * bpp;
      out[di] = cur[si];
      out[di + 1] = cur[si + 1];
      out[di + 2] = cur[si + 2];
      out[di + 3] = bpp === 4 ? cur[si + 3] : 255;
    }
    cur.copy(prev);
  }
  return { w, h, px: out };
}

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function renderRealPreview(mapJson) {
  const atlas = decodePng(readFileSync(TILES_PNG));
  const outW = W * T;
  const outH = H * T;
  const out = Buffer.alloc(outW * outH * 4);
  const cols = TILES_META.cols;

  const blitTile = (frameIdx, tx, ty) => {
    const sx0 = (frameIdx % cols) * T;
    const sy0 = Math.floor(frameIdx / cols) * T;
    const dx0 = tx * T;
    const dy0 = ty * T;
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const si = ((sy0 + y) * atlas.w + (sx0 + x)) * 4;
        const sa = atlas.px[si + 3];
        if (sa === 0) continue;
        const di = ((dy0 + y) * outW + (dx0 + x)) * 4;
        if (sa === 255 || out[di + 3] === 0) {
          out[di] = atlas.px[si];
          out[di + 1] = atlas.px[si + 1];
          out[di + 2] = atlas.px[si + 2];
          out[di + 3] = sa;
        } else {
          const a = sa / 255;
          const ia = 1 - a;
          out[di] = Math.round(atlas.px[si] * a + out[di] * ia);
          out[di + 1] = Math.round(atlas.px[si + 1] * a + out[di + 1] * ia);
          out[di + 2] = Math.round(atlas.px[si + 2] * a + out[di + 2] * ia);
          out[di + 3] = 255;
        }
      }
    }
  };

  for (const name of ["floor", "decor", "walls", "chairs", "furniture"]) {
    const layer = mapJson.layers.find((l) => l.name === name);
    if (!layer || !layer.data) continue;
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const g = layer.data[ty * W + tx];
        if (g > 0) blitTile(g - 1, tx, ty);
      }
    }
  }
  // Draw closed glass doors in Room A & B doorways
  blitTile(IDX.DOOR_CLOSED_L, 32, 9);
  blitTile(IDX.DOOR_CLOSED_R, 33, 9);
  blitTile(IDX.DOOR_CLOSED_L, 41, 9);
  blitTile(IDX.DOOR_CLOSED_R, 42, 9);

  writeFileSync(PREVIEW_OUT, encodePng(outW, outH, out));
}

const mapJson = buildCompanyMap();
writeFileSync(MAP_OUT, JSON.stringify(mapJson));
renderRealPreview(mapJson);
console.log(`Built Company map ${W}x${H} (${W * T}x${H * T}px) -> ${MAP_OUT}`);
console.log(`Rendered real Company preview PNG -> ${PREVIEW_OUT}`);
