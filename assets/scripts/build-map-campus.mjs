// Builds the hand-designed 56×38 (1792×1216 px) Campus Tiled map (up to 40 people)
// AND renders its real pixel-accurate preview PNG directly from office-tiles-v2.png.
//
// Composition (same v3.1 rules as Studio & Company floor):
//   - Walls & rooms first (outer walls + daylight windows + glass Meeting Rooms A & B on NE)
//   - Reception (south-center) leads into a Central Atrium Lounge (center)
//   - 8 richly furnished team neighbourhoods (Engineering, Design, Sales, Product, People & HR,
//     Operations, Growth, Support) — ZERO areas with a label without furniture!
//   - Dedicated Town Hall event space (SE) with stage/podium & 9 audience chairs facing stage
//   - Corridors 2–3 tiles wide; no unused patch larger than 4×4 tiles
//   - Every chair faces a desk, table, or stage.
//
// Run: node packages/shared/scripts/build-map-campus.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSeatsObjectGroup } from "./seats-helper.mjs";
import { buildObjectsObjectGroup } from "./objects-helper.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const TILES_META = JSON.parse(readFileSync(resolve(here, "../maps/tiles.json"), "utf8"));
const TILES_PNG = resolve(here, "../../apps/web/public/assets/office-tiles.png");
const MAP_OUT = resolve(here, "../maps/campus.json");
const PREVIEW_OUT = resolve(here, "../../apps/web/public/assets/map-preview-campus.png");

const T = TILES_META.tileSize; // 32
const W = 56;
const H = 38;
const IDX = TILES_META.index;
const TILE_COUNT = Object.keys(IDX).length;
const gid = (name) => {
  if (IDX[name] === undefined) throw new Error(`Unknown v2 tile: ${name}`);
  return IDX[name] + 1;
};

function buildCampusMap() {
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

  // ---------- 1. Floor materials ----------
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      set(floor, x, y, (x + y) % 2 === 0 ? "FLOOR_WARM_A" : "FLOOR_WARM_B");
    }
  }
  // Meeting Room A & B: acoustic carpet
  fill(floor, 36, 1, 43, 8, "FLOOR_MEETING_WARM");
  set(floor, 39, 9, "FLOOR_MEETING_WARM");
  set(floor, 40, 9, "FLOOR_MEETING_WARM");
  fill(floor, 45, 1, 54, 8, "FLOOR_MEETING_WARM");
  set(floor, 49, 9, "FLOOR_MEETING_WARM");
  set(floor, 50, 9, "FLOOR_MEETING_WARM");
  // Town Hall (SE): acoustic event floor
  fill(floor, 46, 25, 54, 36, "FLOOR_FOCUS");
  // Coffee & Refreshment bar inside Central Atrium east edge: terrazzo
  fill(floor, 28, 13, 33, 18, "FLOOR_CAFE");

  // ---------- 2. Outer Walls & Glass Meeting Rooms ----------
  for (let x = 0; x < W; x++) {
    let topName = "WALL_SOLID";
    if ([3, 8, 15, 20, 27, 32, 37, 42, 47, 53].includes(x)) topName = "WALL_WINDOW";
    else if (x === 5 || x === 17 || x === 29) topName = "WALL_ART_A";
    else if (x === 10 || x === 22 || x === 34) topName = "WALL_ART_B";
    else if (x === 39 || x === 49) topName = "WALL_WHITEBOARD_L";
    else if (x === 40 || x === 50) topName = "WALL_WHITEBOARD_R";
    set(walls, x, 0, topName);
    if (x > 0 && x < W - 1) set(decor, x, 1, "SHADOW_WALL");

    // South wall with 4-tile entrance gap at x = 22..25
    if (x < 22 || x > 25) set(walls, x, H - 1, "WALL_CAP");
  }
  for (let y = 1; y < H - 1; y++) {
    set(walls, 0, y, "WALL_CAP");
    set(walls, W - 1, y, "WALL_CAP");
  }
  fill(decor, 22, 36, 25, 37, "WELCOME_MAT");

  // Glass walls for Meeting Room A (36..43, 1..8) and Meeting Room B (45..54, 1..8)
  for (let y = 1; y <= 9; y++) {
    set(walls, 35, y, "GLASS_V");
    set(walls, 44, y, "GLASS_V");
  }
  for (let x = 35; x <= 54; x++) {
    if (x === 39 || x === 40 || x === 49 || x === 50) continue;
    set(walls, x, 9, "GLASS_H");
  }

  // ---------- 3. Furniture (all 12 areas + Central Atrium fully furnished) ----------

  // Meeting Room A (NE, 6 seats)
  set(furniture, 38, 4, "MEET_TL");
  set(furniture, 39, 4, "MEET_TM");
  set(furniture, 40, 4, "MEET_TR");
  set(furniture, 38, 5, "MEET_BL");
  set(furniture, 39, 5, "MEET_BM");
  set(furniture, 40, 5, "MEET_BR");
  for (const cx of [38, 39, 40]) {
    set(chairs, cx, 3, "CHAIR_WOOD_D");
    set(chairs, cx, 6, "CHAIR_WOOD_U");
  }
  set(furniture, 36, 1, "PLANT_A");
  set(furniture, 43, 1, "PLANT_B");
  set(furniture, 36, 7, "LAMP_STAND");
  set(furniture, 43, 7, "SHELF_L");

  // Meeting Room B (NE, 10 seats)
  set(furniture, 47, 4, "MEET_TL");
  set(furniture, 48, 4, "MEET_TM");
  set(furniture, 49, 4, "MEET_TM");
  set(furniture, 50, 4, "MEET_TM");
  set(furniture, 51, 4, "MEET_TR");
  set(furniture, 47, 5, "MEET_BL");
  set(furniture, 48, 5, "MEET_BM");
  set(furniture, 49, 5, "MEET_BM");
  set(furniture, 50, 5, "MEET_BM");
  set(furniture, 51, 5, "MEET_BR");
  for (const cx of [47, 48, 49, 50, 51]) {
    set(chairs, cx, 3, "CHAIR_WOOD_D");
    set(chairs, cx, 6, "CHAIR_WOOD_U");
  }
  set(furniture, 45, 1, "PLANT_A");
  set(furniture, 54, 1, "PLANT_B");
  set(furniture, 45, 7, "LAMP_STAND");
  set(furniture, 54, 7, "SHELF_R");

  // Team 1: Engineering (NW, x=1..11, y=1..10) — 6 dual-monitor desks, server racks, shelves
  rug(2, 3, 10, 9, "RUG_GREEN");
  set(furniture, 1, 1, "PROP_SERVER_RACK");
  set(furniture, 2, 1, "PROP_SERVER_RACK");
  set(furniture, 4, 1, "SHELF_L");
  set(furniture, 5, 1, "SHELF_R");
  set(furniture, 10, 1, "PLANT_A");
  set(furniture, 3, 4, "DESK_DUAL_MON");
  set(furniture, 4, 4, "DESK_L_MON");
  set(furniture, 5, 4, "DESK_M_LAPTOP");
  for (const cx of [3, 4, 5]) set(chairs, cx, 5, "CHAIR_MOD_U");
  set(furniture, 3, 7, "DESK_DUAL_MON");
  set(furniture, 4, 7, "DESK_M_LAPTOP");
  set(furniture, 5, 7, "DESK_DUAL_MON");
  for (const cx of [3, 4, 5]) set(chairs, cx, 8, "CHAIR_MOD_U");
  set(furniture, 8, 4, "DESK_L_MON");
  set(furniture, 9, 4, "DESK_DUAL_MON");
  for (const cx of [8, 9]) set(chairs, cx, 5, "CHAIR_MOD_U");
  set(furniture, 9, 8, "LAMP_STAND");
  fill(furniture, 1, 10, 4, 10, "DIVIDER_BLUE");
  fill(furniture, 8, 10, 11, 10, "DIVIDER_BLUE");

  // Team 2: Design (N-W2, x=13..22, y=1..10) — 6 creative tablet desks, easels, shelves
  rug(14, 3, 21, 9, "RUG_RUST");
  set(furniture, 13, 1, "PROP_EASEL");
  set(furniture, 16, 1, "SHELF_L");
  set(furniture, 17, 1, "SHELF_R");
  set(furniture, 22, 1, "PROP_EASEL");
  set(furniture, 15, 4, "DESK_TABLET");
  set(furniture, 16, 4, "DESK_R_NOTE");
  set(furniture, 17, 4, "DESK_TABLET");
  for (const cx of [15, 16, 17]) set(chairs, cx, 5, "CHAIR_MOD_U");
  set(furniture, 15, 7, "DESK_TABLET");
  set(furniture, 16, 7, "DESK_M_LAPTOP");
  set(furniture, 17, 7, "DESK_TABLET");
  for (const cx of [15, 16, 17]) set(chairs, cx, 8, "CHAIR_MOD_U");
  set(furniture, 20, 6, "ROUND_TABLE");
  set(chairs, 19, 6, "CHAIR_WOOD_R");
  set(chairs, 21, 6, "CHAIR_WOOD_L");
  set(furniture, 21, 8, "PLANT_B");
  fill(furniture, 13, 10, 16, 10, "DIVIDER_RUST");
  fill(furniture, 20, 10, 22, 10, "DIVIDER_RUST");

  // Team 7: Sales (N-center, x=24..33, y=1..10) — 6 workstations, kanban board, shelves
  rug(25, 3, 32, 9, "RUG_BLUE");
  set(furniture, 24, 1, "PLANT_A");
  set(furniture, 26, 1, "PROP_KANBAN");
  set(furniture, 29, 1, "SHELF_L");
  set(furniture, 30, 1, "SHELF_R");
  set(furniture, 33, 1, "PLANT_B");
  set(furniture, 26, 4, "DESK_L_MON");
  set(furniture, 27, 4, "DESK_M_LAPTOP");
  set(furniture, 28, 4, "DESK_L_MON");
  for (const cx of [26, 27, 28]) set(chairs, cx, 5, "CHAIR_MOD_U");
  set(furniture, 26, 7, "DESK_M_LAPTOP");
  set(furniture, 27, 7, "DESK_L_MON");
  set(furniture, 28, 7, "DESK_R_NOTE");
  for (const cx of [26, 27, 28]) set(chairs, cx, 8, "CHAIR_MOD_U");
  set(furniture, 31, 6, "ROUND_TABLE");
  set(chairs, 30, 6, "CHAIR_WOOD_R");
  set(chairs, 32, 6, "CHAIR_WOOD_L");
  set(furniture, 32, 8, "LAMP_STAND");
  fill(furniture, 24, 10, 27, 10, "DIVIDER_BLUE");
  fill(furniture, 31, 10, 33, 10, "DIVIDER_BLUE");

  // Team 3: Product (W-mid, x=1..11, y=13..22) — 6 workstations, kanban, shelves
  rug(2, 14, 10, 21, "RUG_BLUE");
  fill(furniture, 1, 13, 4, 13, "DIVIDER_BLUE");
  fill(furniture, 8, 13, 11, 13, "DIVIDER_BLUE");
  set(furniture, 2, 14, "PROP_KANBAN");
  set(furniture, 9, 14, "SHELF_L");
  set(furniture, 10, 14, "SHELF_R");
  set(furniture, 3, 15, "DESK_DUAL_MON");
  set(furniture, 4, 15, "DESK_M_LAPTOP");
  set(furniture, 5, 15, "DESK_R_NOTE");
  for (const cx of [3, 4, 5]) set(chairs, cx, 16, "CHAIR_MOD_U");
  set(furniture, 3, 19, "DESK_L_MON");
  set(furniture, 4, 19, "DESK_M_LAPTOP");
  set(furniture, 5, 19, "DESK_DUAL_MON");
  for (const cx of [3, 4, 5]) set(chairs, cx, 20, "CHAIR_MOD_U");
  set(furniture, 8, 18, "ROUND_TABLE");
  set(chairs, 7, 18, "CHAIR_WOOD_R");
  set(chairs, 9, 18, "CHAIR_WOOD_L");
  set(furniture, 1, 21, "PLANT_A");
  set(furniture, 10, 21, "LAMP_STAND");

  // Team 6: People & HR (SW, x=1..11, y=25..36) — 6 workstations + cozy interview lounge
  rug(2, 26, 10, 35, "RUG_GOLD");
  fill(furniture, 1, 25, 4, 25, "DIVIDER_GOLD");
  fill(furniture, 8, 25, 11, 25, "DIVIDER_GOLD");
  set(furniture, 1, 26, "PLANT_B");
  set(furniture, 9, 26, "SHELF_L");
  set(furniture, 10, 26, "SHELF_R");
  set(furniture, 3, 27, "DESK_L_MON");
  set(furniture, 4, 27, "DESK_M_LAPTOP");
  set(furniture, 5, 27, "DESK_R_NOTE");
  for (const cx of [3, 4, 5]) set(chairs, cx, 28, "CHAIR_MOD_U");
  set(furniture, 3, 30, "DESK_M_LAPTOP");
  set(furniture, 4, 30, "DESK_L_MON");
  set(furniture, 5, 30, "DESK_R_NOTE");
  for (const cx of [3, 4, 5]) set(chairs, cx, 31, "CHAIR_MOD_U");
  // Cozy 1:1 interview sofa & table
  set(furniture, 4, 34, "SOFA_GREEN_L");
  set(furniture, 5, 34, "SOFA_GREEN_M");
  set(furniture, 6, 34, "SOFA_GREEN_R");
  set(furniture, 8, 33, "ROUND_TABLE");
  set(chairs, 7, 33, "CHAIR_WOOD_R");
  set(chairs, 9, 33, "CHAIR_WOOD_L");
  set(furniture, 1, 35, "LAMP_STAND");
  set(furniture, 10, 35, "PLANT_A");

  // Central Atrium & Coffee Bar (center, x=14..33, y=13..23) — 2 sofa circles + espresso bar
  rug(15, 14, 26, 22, "RUG_GOLD");
  set(furniture, 15, 14, "PLANT_A");
  set(furniture, 26, 14, "LAMP_STAND");
  set(furniture, 15, 22, "LAMP_STAND");
  set(furniture, 26, 22, "PLANT_B");
  // West conversation circle
  set(furniture, 17, 15, "SOFA_RUST_L");
  set(furniture, 18, 15, "SOFA_RUST_M");
  set(furniture, 19, 15, "SOFA_RUST_R");
  set(furniture, 18, 17, "ROUND_TABLE");
  set(chairs, 17, 17, "CHAIR_WOOD_R");
  set(chairs, 19, 17, "CHAIR_WOOD_L");
  set(furniture, 17, 19, "SOFA_GREEN_L");
  set(furniture, 18, 19, "SOFA_GREEN_M");
  set(furniture, 19, 19, "SOFA_GREEN_R");
  // East conversation circle
  set(furniture, 22, 15, "SOFA_GREEN_L");
  set(furniture, 23, 15, "SOFA_GREEN_M");
  set(furniture, 24, 15, "SOFA_GREEN_R");
  set(furniture, 23, 17, "ROUND_TABLE");
  set(chairs, 22, 17, "CHAIR_WOOD_R");
  set(chairs, 24, 17, "CHAIR_WOOD_L");
  set(furniture, 22, 19, "SOFA_RUST_L");
  set(furniture, 23, 19, "SOFA_RUST_M");
  set(furniture, 24, 19, "SOFA_RUST_R");
  // Atrium Coffee Bar (east side, x=28..33, y=13..18)
  set(furniture, 28, 13, "PROP_WATER_COOLER");
  set(furniture, 29, 13, "COUNTER_COFFEE");
  set(furniture, 30, 13, "COUNTER_SINK");
  set(furniture, 31, 13, "COUNTER_PLATES");
  set(furniture, 32, 13, "COUNTER_COFFEE");
  set(furniture, 33, 13, "PLANT_A");
  // Communal 3-tile break-room dining table + mug shelf + south bistro table
  set(furniture, 29, 16, "DESK_PLAIN_L");
  set(furniture, 30, 16, "DESK_PLAIN_M");
  set(furniture, 31, 16, "DESK_PLAIN_R");
  for (const cx of [29, 30, 31]) {
    set(chairs, cx, 15, "CHAIR_WOOD_D");
    set(chairs, cx, 17, "CHAIR_WOOD_U");
  }
  set(furniture, 33, 16, "SHELF_M");
  set(furniture, 28, 18, "PLANT_B");
  set(furniture, 30, 21, "ROUND_TABLE");
  set(chairs, 29, 21, "CHAIR_WOOD_R");
  set(chairs, 31, 21, "CHAIR_WOOD_L");

  // Reception (S-center, x=14..33, y=26..36) — reception desk, welcome rug, waiting lounges
  rug(22, 31, 25, 34, "RUG_GOLD");
  set(furniture, 22, 28, "DESK_FRONT_L");
  set(furniture, 23, 28, "DESK_FRONT_M");
  set(furniture, 24, 28, "DESK_FRONT_M");
  set(furniture, 25, 28, "DESK_FRONT_R");
  set(chairs, 23, 27, "CHAIR_MOD_D");
  set(chairs, 24, 27, "CHAIR_MOD_D");
  set(furniture, 21, 28, "PLANT_A");
  set(furniture, 26, 28, "PLANT_B");
  // Waiting lounges flanking reception
  rug(15, 28, 19, 34, "RUG_RUST");
  set(furniture, 17, 30, "ROUND_TABLE");
  set(chairs, 16, 30, "CHAIR_WOOD_R");
  set(chairs, 18, 30, "CHAIR_WOOD_L");
  set(furniture, 16, 33, "SOFA_RUST_L");
  set(furniture, 17, 33, "SOFA_RUST_M");
  set(furniture, 18, 33, "SOFA_RUST_R");
  set(furniture, 15, 28, "LAMP_STAND");

  rug(28, 28, 32, 34, "RUG_GREEN");
  set(furniture, 30, 30, "ROUND_TABLE");
  set(chairs, 29, 30, "CHAIR_WOOD_R");
  set(chairs, 31, 30, "CHAIR_WOOD_L");
  set(furniture, 29, 33, "SOFA_GREEN_L");
  set(furniture, 30, 33, "SOFA_GREEN_M");
  set(furniture, 31, 33, "SOFA_GREEN_R");
  set(furniture, 32, 28, "LAMP_STAND");
  set(furniture, 20, 35, "PLANT_B");
  set(furniture, 27, 35, "PLANT_A");

  // Corridor accents (keeps all main walkways 2–3+ tiles wide)
  set(furniture, 13, 11, "PLANT_A");
  set(furniture, 35, 11, "PROP_KANBAN");
  set(furniture, 13, 23, "PLANT_A");
  set(furniture, 35, 23, "PLANT_B");

  // Team 4: Operations (E-mid-W, x=36..44, y=12..21) — 6 workstations, water cooler, shelves
  rug(37, 13, 43, 20, "RUG_GREEN");
  fill(furniture, 36, 12, 38, 12, "DIVIDER_SAGE");
  fill(furniture, 42, 12, 44, 12, "DIVIDER_SAGE");
  set(furniture, 36, 13, "PROP_WATER_COOLER");
  set(furniture, 42, 13, "SHELF_L");
  set(furniture, 43, 13, "SHELF_R");
  set(furniture, 38, 15, "DESK_L_MON");
  set(furniture, 39, 15, "DESK_M_LAPTOP");
  set(furniture, 40, 15, "DESK_L_MON");
  for (const cx of [38, 39, 40]) set(chairs, cx, 16, "CHAIR_MOD_U");
  set(furniture, 38, 18, "DESK_M_LAPTOP");
  set(furniture, 39, 18, "DESK_L_MON");
  set(furniture, 40, 18, "DESK_R_NOTE");
  for (const cx of [38, 39, 40]) set(chairs, cx, 19, "CHAIR_MOD_U");
  set(furniture, 43, 19, "PLANT_A");

  // Team 5: Growth (E-mid-E, x=46..54, y=12..21) — 6 workstations, kanban, shelves
  rug(47, 13, 53, 20, "RUG_GOLD");
  fill(furniture, 46, 12, 48, 12, "DIVIDER_GOLD");
  fill(furniture, 52, 12, 54, 12, "DIVIDER_GOLD");
  set(furniture, 47, 13, "PROP_KANBAN");
  set(furniture, 52, 13, "SHELF_L");
  set(furniture, 53, 13, "SHELF_R");
  set(furniture, 48, 15, "DESK_DUAL_MON");
  set(furniture, 49, 15, "DESK_M_LAPTOP");
  set(furniture, 50, 15, "DESK_L_MON");
  for (const cx of [48, 49, 50]) set(chairs, cx, 16, "CHAIR_MOD_U");
  set(furniture, 48, 18, "DESK_L_MON");
  set(furniture, 49, 18, "DESK_M_LAPTOP");
  set(furniture, 50, 18, "DESK_R_NOTE");
  for (const cx of [48, 49, 50]) set(chairs, cx, 19, "CHAIR_MOD_U");
  set(furniture, 53, 19, "LAMP_STAND");

  // Team 8: Support (SE-W, x=36..44, y=25..36) — 6 workstations + helpdesk collab table
  rug(37, 26, 43, 35, "RUG_RUST");
  fill(furniture, 36, 25, 38, 25, "DIVIDER_RUST");
  fill(furniture, 42, 25, 44, 25, "DIVIDER_RUST");
  set(furniture, 36, 26, "PLANT_A");
  set(furniture, 42, 26, "SHELF_L");
  set(furniture, 43, 26, "SHELF_R");
  set(furniture, 38, 28, "DESK_DUAL_MON");
  set(furniture, 39, 28, "DESK_L_MON");
  set(furniture, 40, 28, "DESK_M_LAPTOP");
  for (const cx of [38, 39, 40]) set(chairs, cx, 29, "CHAIR_MOD_U");
  set(furniture, 38, 31, "DESK_L_MON");
  set(furniture, 39, 31, "DESK_DUAL_MON");
  set(furniture, 40, 31, "DESK_R_NOTE");
  for (const cx of [38, 39, 40]) set(chairs, cx, 32, "CHAIR_MOD_U");
  set(furniture, 40, 34, "ROUND_TABLE");
  set(chairs, 39, 34, "CHAIR_WOOD_R");
  set(chairs, 41, 34, "CHAIR_WOOD_L");
  set(furniture, 36, 35, "LAMP_STAND");

  // Town Hall Event Space (SE, x=46..54, y=25..36) — stage/podium facing 9 audience chairs
  set(furniture, 46, 25, "PLANT_A");
  set(furniture, 54, 25, "PLANT_B");
  set(furniture, 49, 26, "DESK_FRONT_L");
  set(furniture, 50, 26, "DESK_FRONT_M");
  set(furniture, 51, 26, "DESK_FRONT_R");
  set(furniture, 47, 26, "LAMP_STAND");
  set(furniture, 53, 26, "LAMP_STAND");
  // 3 rows × 3 audience chairs facing the stage/podium (north = CHAIR_WOOD_U)
  for (const ry of [29, 31, 33]) {
    for (const cx of [48, 50, 52]) {
      set(chairs, cx, ry, "CHAIR_WOOD_U");
    }
  }
  set(furniture, 46, 35, "SHELF_L");
  set(furniture, 54, 35, "PLANT_A");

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
    rectObj(1, "Meeting room A", 36, 1, 43, 8, {
      areaId: "room-a",
      private: true,
      spaceType: "meeting_small",
      accent: "#1d4ed8",
    }),
    rectObj(2, "Meeting room B", 45, 1, 54, 8, {
      areaId: "room-b",
      private: true,
      spaceType: "meeting_large",
      accent: "#1d4ed8",
    }),
    rectObj(3, "Engineering", 1, 1, 11, 10, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#2f6fed",
    }),
    rectObj(4, "Design", 13, 1, 22, 10, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#c66527",
    }),
    rectObj(5, "Sales", 24, 1, 33, 10, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#0ea5e9",
    }),
    rectObj(6, "Product", 1, 13, 11, 22, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#3d5d82",
    }),
    rectObj(7, "People & HR", 1, 25, 11, 36, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#7c3aed",
    }),
    rectObj(8, "Central Atrium", 14, 13, 33, 23, {
      areaId: "open",
      private: false,
      spaceType: "lounge",
      accent: "#947738",
    }),
    rectObj(9, "Operations", 36, 12, 44, 21, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#409c62",
    }),
    rectObj(10, "Growth", 46, 12, 54, 21, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#947738",
    }),
    rectObj(11, "Support", 36, 25, 44, 36, {
      areaId: "open",
      private: false,
      spaceType: "team",
      accent: "#ec4899",
    }),
    rectObj(12, "Town Hall", 46, 25, 54, 36, {
      areaId: "open",
      private: false,
      spaceType: "town_hall",
      accent: "#b45309",
    }),
    rectObj(13, "Reception", 14, 26, 33, 36, {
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
    nextobjectid: 20,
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
          rectObj(14, "Room A door", 39, 9, 40, 9, { areaId: "room-a" }),
          rectObj(15, "Room B door", 49, 9, 50, 9, { areaId: "room-b" }),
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
            id: 16,
            name: "spawn",
            type: "",
            x: 23.5 * T,
            y: 33.5 * T,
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
        petTile: { tx: 21, ty: 17 },
        extras: [
          {
            id: "tv-atrium",
            kind: "tv",
            label: "Atrium TV",
            tx: 21,
            ty: 14,
            approach: { tx: 21, ty: 14 },
          },
          {
            id: "speaker-atrium",
            kind: "speaker",
            label: "Atrium Speaker",
            tx: 25,
            ty: 15,
            approach: { tx: 25, ty: 16 },
          },
          {
            id: "arcade-atrium",
            kind: "arcade",
            label: "Arcade Corner",
            tx: 16,
            ty: 21,
            approach: { tx: 17, ty: 21 },
          },
          {
            id: "gong-reception",
            kind: "gong",
            label: "Celebration Gong",
            tx: 27,
            ty: 28,
            approach: { tx: 27, ty: 29 },
          },
          {
            id: "pet-biscuit",
            kind: "pet",
            label: "Biscuit (Office Corgi)",
            tx: 29,
            ty: 17,
            approach: { tx: 29, ty: 17 },
          },
          {
            id: "pet-pip",
            kind: "pet",
            label: "Pip (Office Budgie)",
            tx: 22,
            ty: 29,
            approach: { tx: 22, ty: 29 },
          },
          {
            id: "pet-clover",
            kind: "pet",
            label: "Clover (Office Bunny)",
            tx: 16,
            ty: 13,
            approach: { tx: 16, ty: 13 },
          },
          {
            id: "pet-rusty",
            kind: "pet",
            label: "Rusty (Office Fox)",
            tx: 34,
            ty: 21,
            approach: { tx: 34, ty: 21 },
          },
          {
            id: "pet-boba",
            kind: "pet",
            label: "Boba (Red Panda)",
            tx: 20,
            ty: 23,
            approach: { tx: 20, ty: 23 },
          },
          {
            id: "pet-pebble",
            kind: "pet",
            label: "Pebble (Office Frog)",
            tx: 33,
            ty: 28,
            approach: { tx: 33, ty: 28 },
          },
          {
            id: "pet-shadow",
            kind: "pet",
            label: "Shadow (Tuxedo Cat)",
            tx: 28,
            ty: 12,
            approach: { tx: 28, ty: 12 },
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
  blitTile(IDX.DOOR_CLOSED_L, 39, 9);
  blitTile(IDX.DOOR_CLOSED_R, 40, 9);
  blitTile(IDX.DOOR_CLOSED_L, 49, 9);
  blitTile(IDX.DOOR_CLOSED_R, 50, 9);

  writeFileSync(PREVIEW_OUT, encodePng(outW, outH, out));
}

const mapJson = buildCampusMap();
writeFileSync(MAP_OUT, JSON.stringify(mapJson));
renderRealPreview(mapJson);
console.log(`Built Campus map ${W}x${H} (${W * T}x${H * T}px) -> ${MAP_OUT}`);
console.log(`Rendered real Campus preview PNG -> ${PREVIEW_OUT}`);
