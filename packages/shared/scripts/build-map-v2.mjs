// Generates the full v2 48x32 Tiled-compatible office map using tilesV2.json.
// Single source of truth for both Phaser rendering and server-authoritative collisions.
// Run: pnpm --filter @nearspace/shared map:v2
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const TILES_META = JSON.parse(readFileSync(resolve(here, "../src/art/tilesV2.json"), "utf8"));
const MAP_OUT = resolve(here, "../src/map/office-v2.json");

const T = TILES_META.tileSize; // 32
const W = 48;
const H = 32;
const IDX = TILES_META.index;
const TILE_COUNT = Object.keys(IDX).length;
const gid = (name) => {
  if (IDX[name] === undefined) throw new Error(`Unknown v2 tile: ${name}`);
  return IDX[name] + 1; // Tiled 1-based GID
};

function buildMapV2() {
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

  // ---------- 1. Base Floor (swappable theme tiles: FLOOR_WARM_A / FLOOR_WARM_B) ----------
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      set(floor, x, y, (x + y) % 2 === 0 ? "FLOOR_WARM_A" : "FLOOR_WARM_B");
    }
  }

  // Zone-specific stone floors
  fill(floor, 30, 1, 36, 8, "FLOOR_MEETING_WARM"); // Meeting room A
  fill(floor, 38, 1, 46, 8, "FLOOR_MEETING_WARM"); // Meeting room B
  set(floor, 32, 9, "FLOOR_MEETING_WARM"); // Room A door threshold
  set(floor, 33, 9, "FLOOR_MEETING_WARM");
  set(floor, 41, 9, "FLOOR_MEETING_WARM"); // Room B door threshold
  set(floor, 42, 9, "FLOOR_MEETING_WARM");
  fill(floor, 30, 16, 36, 22, "FLOOR_FOCUS"); // Focus Zone
  fill(floor, 38, 16, 46, 30, "FLOOR_CAFE"); // Cafeteria
  fill(floor, 30, 24, 37, 30, "FLOOR_CAFE"); // Lounge

  // ---------- 2. Outer Walls (north with windows, maps, art & whiteboards) ----------
  for (let x = 0; x < W; x++) {
    let topName = "WALL_SOLID";
    if ([3, 7, 11, 17, 21, 25, 30, 35, 39, 44].includes(x)) topName = "WALL_WINDOW";
    else if (x === 5) topName = "WALL_MAP_L";
    else if (x === 6) topName = "WALL_MAP_R";
    else if (x === 9 || x === 19 || x === 23) topName = "WALL_ART_A";
    else if (x === 13 || x === 27) topName = "WALL_ART_B";
    else if (x === 32 || x === 41) topName = "WALL_WHITEBOARD_L";
    else if (x === 33 || x === 42) topName = "WALL_WHITEBOARD_R";
    set(walls, x, 0, topName);
    if (x > 0 && x < W - 1) set(decor, x, 1, "SHADOW_WALL");

    // South outer wall with 4-tile entrance gap at x = 22..25
    if (x < 22 || x > 25) set(walls, x, H - 1, "WALL_CAP");
  }
  for (let y = 1; y < H - 1; y++) {
    set(walls, 0, y, "WALL_CAP");
    set(walls, W - 1, y, "WALL_CAP");
  }

  // Welcome mat at south entrance (non-blocking)
  fill(decor, 22, 29, 25, 31, "WELCOME_MAT");

  // ---------- 3. Glass Private Meeting Rooms (Room A & Room B) ----------
  for (let y = 1; y <= 9; y++) {
    set(walls, 29, y, "GLASS_V");
    set(walls, 37, y, "GLASS_V");
  }
  for (let x = 29; x <= 46; x++) {
    if (x === 32 || x === 33 || x === 41 || x === 42) continue; // sliding glass doors (walkable!)
    set(walls, x, 9, "GLASS_H");
  }

  // Room A conference table (3x2) + chairs + plants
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

  // Room B conference table (3x2) + chairs + plants + bookshelf
  set(furniture, 41, 4, "MEET_TL");
  set(furniture, 42, 4, "MEET_TM");
  set(furniture, 43, 4, "MEET_TR");
  set(furniture, 41, 5, "MEET_BL");
  set(furniture, 42, 5, "MEET_BM");
  set(furniture, 43, 5, "MEET_BR");
  for (const cx of [41, 42, 43]) {
    set(chairs, cx, 3, "CHAIR_WOOD_D");
    set(chairs, cx, 6, "CHAIR_WOOD_U");
  }
  set(furniture, 38, 1, "PLANT_B");
  set(furniture, 46, 1, "PLANT_A");
  set(furniture, 46, 7, "SHELF_L");
  set(furniture, 38, 7, "LAMP_STAND");

  // ---------- 4. Engineering Team Cluster (Top-Left, open) ----------
  rug(2, 3, 12, 9, "RUG_GREEN");
  for (const dy of [4, 7]) {
    for (const dx of [3, 8]) {
      set(furniture, dx, dy, "DESK_DUAL_MON");
      set(furniture, dx + 1, dy, "DESK_L_MON");
      set(furniture, dx + 2, dy, "DESK_M_LAPTOP");
      for (let i = 0; i < 3; i++) set(chairs, dx + i, dy + 1, "CHAIR_MOD_U");
    }
  }
  for (let x = 2; x <= 12; x++) {
    if (x >= 6 && x <= 8) continue;
    set(furniture, x, 11, "DIVIDER_BLUE");
  }
  set(furniture, 1, 1, "PROP_SERVER_RACK");
  set(furniture, 2, 1, "PROP_SERVER_RACK");
  set(furniture, 3, 1, "SHELF_L");
  set(furniture, 12, 1, "PLANT_A");
  set(furniture, 1, 10, "PLANT_B");
  set(furniture, 12, 10, "LAMP_STAND");

  // ---------- 5. Design Team Cluster (Top-Center, open) ----------
  rug(16, 3, 26, 9, "RUG_RUST");
  for (const dy of [4, 7]) {
    for (const dx of [17, 22]) {
      set(furniture, dx, dy, "DESK_TABLET");
      set(furniture, dx + 1, dy, "DESK_R_NOTE");
      set(furniture, dx + 2, dy, "DESK_TABLET");
      for (let i = 0; i < 3; i++) set(chairs, dx + i, dy + 1, "CHAIR_MOD_U");
    }
  }
  for (let x = 16; x <= 26; x++) {
    if (x >= 20 && x <= 22) continue;
    set(furniture, x, 11, "DIVIDER_RUST");
  }
  set(furniture, 15, 1, "PROP_EASEL");
  set(furniture, 25, 1, "PROP_EASEL");
  set(furniture, 26, 1, "SHELF_L");
  set(furniture, 15, 10, "LAMP_STAND");
  set(furniture, 27, 10, "PLANT_A");
  set(furniture, 27, 2, "PLANT_B");

  // ---------- 6. Product Team Cluster (Bottom-Left, open) ----------
  // NOTE: y=26..29 stays clear so walking straight west from spawn reaches outer wall cleanly.
  rug(2, 18, 12, 24, "RUG_BLUE");
  for (const dy of [19, 22]) {
    for (const dx of [3, 8]) {
      set(furniture, dx, dy, "DESK_M_LAPTOP");
      set(furniture, dx + 1, dy, "DESK_R_NOTE");
      set(furniture, dx + 2, dy, "DESK_L_MON");
      for (let i = 0; i < 3; i++) set(chairs, dx + i, dy + 1, "CHAIR_MOD_U");
    }
  }
  for (let x = 2; x <= 12; x++) {
    if (x >= 6 && x <= 8) continue;
    set(furniture, x, 16, "DIVIDER_GOLD");
  }
  set(furniture, 1, 17, "PLANT_A");
  set(furniture, 2, 17, "PROP_KANBAN");
  set(furniture, 12, 17, "PROP_KANBAN");
  set(furniture, 13, 17, "PLANT_B");
  set(furniture, 1, 24, "SHELF_L");
  set(furniture, 13, 24, "LAMP_STAND");
  set(furniture, 2, 29, "PLANT_B");
  set(furniture, 9, 29, "PLANT_A");

  // ---------- 6b. Central Social Hub (Mid-Center, connects all neighbourhoods) ----------
  // Keeps x=21..25 clear for vertical reception-to-corridor flow and y=13..15 main corridor open.
  rug(16, 16, 20, 20, "RUG_GOLD");
  set(furniture, 18, 18, "ROUND_TABLE");
  set(chairs, 17, 18, "CHAIR_WOOD_R");
  set(chairs, 19, 18, "CHAIR_WOOD_L");
  set(furniture, 16, 16, "PROP_WATER_COOLER");
  set(furniture, 20, 16, "LAMP_STAND");

  rug(26, 16, 28, 20, "RUG_GREEN");
  set(furniture, 27, 17, "ROUND_TABLE");
  set(chairs, 27, 18, "CHAIR_WOOD_U");
  set(furniture, 27, 20, "PLANT_A");

  // ---------- 7. Reception & Entrance (Bottom-Center, open) ----------
  // Spawn is (23.5, 27.5); Demo Bot Alex is (23.5, 22) -> keep x=21..25 clear vertically!
  set(furniture, 17, 24, "DESK_PLAIN_L");
  set(furniture, 18, 24, "DESK_PLAIN_M");
  set(furniture, 19, 24, "DESK_PLAIN_R");
  set(furniture, 16, 24, "PLANT_B");
  set(furniture, 20, 24, "PLANT_A");
  // Cozy waiting bench near entrance (below y=27 test corridor)
  set(furniture, 16, 29, "SOFA_GREEN_L");
  set(furniture, 17, 29, "SOFA_GREEN_M");
  set(furniture, 18, 29, "SOFA_GREEN_R");
  set(furniture, 20, 29, "LAMP_STAND");
  set(furniture, 27, 29, "PLANT_B");
  // Subtle accent bookshelf between Design/Reception and Focus corridor
  set(furniture, 15, 20, "PLANT_A");
  set(furniture, 27, 20, "PLANT_A");

  // ---------- 8. Focus Zone (Mid-Right, clearly signed quiet zone) ----------
  rug(31, 17, 35, 21, "RUG_GOLD");
  for (let x = 30; x <= 36; x++) {
    if (x === 33 || x === 34) continue;
    set(furniture, x, 16, "DIVIDER_SAGE");
  }
  set(walls, 36, 17, "GLASS_V");
  set(walls, 36, 18, "GLASS_V");
  set(walls, 36, 19, "GLASS_V");
  set(walls, 36, 20, "GLASS_V");
  set(walls, 36, 21, "GLASS_V");
  // Individual quiet carrel desks
  for (const dy of [17, 20]) {
    set(furniture, 31, dy, "DESK_L_MON");
    set(furniture, 33, dy, "DESK_M_LAPTOP");
    set(furniture, 35, dy, "DESK_R_NOTE");
    set(chairs, 31, dy + 1, "CHAIR_MOD_U");
    set(chairs, 33, dy + 1, "CHAIR_MOD_U");
    set(chairs, 35, dy + 1, "CHAIR_MOD_U");
  }
  set(furniture, 30, 16, "LAMP_STAND");
  set(furniture, 30, 22, "PLANT_B");

  // ---------- 9. Cafeteria & Lounge (Bottom-Right, open) ----------
  // Espresso counter bar
  set(furniture, 39, 17, "COUNTER_COFFEE");
  set(furniture, 40, 17, "COUNTER_SINK");
  set(furniture, 41, 17, "COUNTER_PLATES");
  set(furniture, 42, 17, "COUNTER_BOTTLES");
  set(furniture, 43, 17, "COUNTER_M");
  set(furniture, 44, 17, "COUNTER_COFFEE");
  set(furniture, 45, 17, "COUNTER_M");
  set(furniture, 46, 17, "PLANT_A");

  // Bistro round tables + chairs
  set(furniture, 40, 20, "ROUND_TABLE");
  set(chairs, 39, 20, "CHAIR_WOOD_R");
  set(chairs, 41, 20, "CHAIR_WOOD_L");
  set(furniture, 44, 20, "ROUND_TABLE");
  set(chairs, 43, 20, "CHAIR_WOOD_R");
  set(chairs, 45, 20, "CHAIR_WOOD_L");

  // Lounge facing sofas around coffee table on terracotta rug
  rug(32, 25, 39, 29, "RUG_RUST");
  set(furniture, 34, 26, "SOFA_RUST_L");
  set(furniture, 35, 26, "SOFA_RUST_M");
  set(furniture, 36, 26, "SOFA_RUST_R");
  set(furniture, 35, 27, "ROUND_TABLE");
  set(furniture, 34, 28, "SOFA_GREEN_L");
  set(furniture, 35, 28, "SOFA_GREEN_M");
  set(furniture, 36, 28, "SOFA_GREEN_R");
  set(furniture, 31, 25, "PLANT_A");
  set(furniture, 31, 29, "LAMP_STAND");
  set(furniture, 41, 26, "LAMP_STAND");
  set(furniture, 45, 29, "PLANT_B");
  set(furniture, 46, 23, "SHELF_M");
  set(furniture, 46, 24, "SHELF_L");
  set(furniture, 42, 29, "SHELF_R");

  // ---------- Layer builders ----------
  const tileLayer = (id, name, data) => ({
    id,
    name,
    type: "tilelayer",
    x: 0,
    y: 0,
    width: W,
    height: H,
    opacity: 1,
    visible: true,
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
    properties: Object.entries(props).map(([n, v]) => ({
      name: n,
      type: typeof v === "boolean" ? "bool" : "string",
      value: v,
    })),
  });

  return {
    compressionlevel: -1,
    width: W,
    height: H,
    tilewidth: T,
    tileheight: T,
    infinite: false,
    orientation: "orthogonal",
    renderorder: "right-down",
    tiledversion: "1.10.2",
    type: "map",
    version: "2.0",
    nextlayerid: 9,
    nextobjectid: 20,
    tilesets: [
      {
        firstgid: 1,
        name: "office-v2",
        image: "office-tiles-v2.png",
        imagewidth: TILES_META.cols * T,
        imageheight: TILES_META.rows * T,
        tilewidth: T,
        tileheight: T,
        tilecount: TILE_COUNT,
        columns: TILES_META.cols,
        margin: 0,
        spacing: 0,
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
        objects: [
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
          rectObj(4, "Design", 15, 1, 27, 12, {
            areaId: "open",
            private: false,
            spaceType: "team",
            accent: "#c66527",
          }),
          rectObj(5, "Product", 1, 16, 13, 25, {
            areaId: "open",
            private: false,
            spaceType: "team",
            accent: "#3d5d82",
          }),
          rectObj(6, "Focus Zone", 30, 16, 36, 22, {
            areaId: "open",
            private: false,
            spaceType: "focus",
            accent: "#409c62",
          }),
          rectObj(7, "Cafeteria", 38, 16, 46, 23, {
            areaId: "open",
            private: false,
            spaceType: "cafeteria",
            accent: "#947738",
          }),
          rectObj(8, "Lounge", 30, 24, 46, 30, {
            areaId: "open",
            private: false,
            spaceType: "lounge",
            accent: "#c66527",
          }),
          rectObj(9, "Reception", 15, 22, 27, 30, {
            areaId: "open",
            private: false,
            spaceType: "reception",
            accent: "#5b4128",
          }),
        ],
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
          rectObj(10, "Room A Door", 32, 9, 33, 9, { areaId: "room-a" }),
          rectObj(11, "Room B Door", 41, 9, 42, 9, { areaId: "room-b" }),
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
            id: 12,
            name: "spawn",
            type: "",
            point: true,
            x: 23.5 * T,
            y: 27.5 * T,
            width: 0,
            height: 0,
            rotation: 0,
            visible: true,
          },
        ],
      },
    ],
  };
}

mkdirSync(dirname(MAP_OUT), { recursive: true });
writeFileSync(MAP_OUT, JSON.stringify(buildMapV2()) + "\n");
console.log(`Built v2 map ${W}x${H} (${TILE_COUNT} tiles) -> ${MAP_OUT}`);
