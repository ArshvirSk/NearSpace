// Builds the hand-designed 26×18 (832×576 px) Studio Tiled map (sized for 10 people)
// AND renders its real pixel-accurate preview PNG directly from the map + office-tiles-v2.png.
//
// Composition:
//   - Walls & rooms first (outer walls + daylight windows + glass Meeting Room A on east)
//   - Reception (south-center) leads directly into Central Lounge (center)
//   - Engineering (NW) and Design (SW) sit around the Central Lounge
//   - Coffee bar & bistro sits on SE beside Meeting Room A
//   - Corridors 2–3 tiles wide; no unused patch larger than 4×4 tiles
//   - Areas defined by walls, partitions, shelves, and floor material (no flat coloured boxes)
//   - Every chair faces a desk or table; avatars sit behind/in front via Y-depth sorting.
//
// Run: node packages/shared/scripts/build-map-studio.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSeatsObjectGroup } from "./seats-helper.mjs";
import { buildObjectsObjectGroup } from "./objects-helper.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const TILES_META = JSON.parse(readFileSync(resolve(here, "../maps/tiles.json"), "utf8"));
const TILES_PNG = resolve(here, "../../apps/web/public/assets/office-tiles.png");
const MAP_OUT = resolve(here, "../maps/studio.json");
const PREVIEW_OUT = resolve(here, "../../apps/web/public/assets/map-preview-studio.png");

const T = TILES_META.tileSize; // 32
const W = 26;
const H = 18;
const IDX = TILES_META.index;
const TILE_COUNT = Object.keys(IDX).length;
const gid = (name) => {
  if (IDX[name] === undefined) throw new Error(`Unknown v2 tile: ${name}`);
  return IDX[name] + 1;
};

function buildStudioMap() {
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
  // Meeting Room A: pale woven acoustic carpet (NE)
  fill(floor, 19, 1, 24, 8, "FLOOR_MEETING_WARM");
  set(floor, 20, 9, "FLOOR_MEETING_WARM");
  set(floor, 21, 9, "FLOOR_MEETING_WARM");
  // Coffee & Bistro corner: warm terrazzo (SE)
  fill(floor, 19, 12, 24, 16, "FLOOR_CAFE");

  // ---------- 2. Outer Walls & Rooms First ----------
  for (let x = 0; x < W; x++) {
    let topName = "WALL_SOLID";
    if ([2, 5, 10, 14, 19, 23].includes(x)) topName = "WALL_WINDOW";
    else if (x === 4 || x === 12) topName = "WALL_ART_A";
    else if (x === 7 || x === 16) topName = "WALL_ART_B";
    else if (x === 21) topName = "WALL_WHITEBOARD_L";
    else if (x === 22) topName = "WALL_WHITEBOARD_R";
    set(walls, x, 0, topName);
    if (x > 0 && x < W - 1) set(decor, x, 1, "SHADOW_WALL");

    // South outer wall with 3-tile entrance gap at x = 12..14
    if (x < 12 || x > 14) set(walls, x, H - 1, "WALL_CAP");
  }
  for (let y = 1; y < H - 1; y++) {
    set(walls, 0, y, "WALL_CAP");
    set(walls, W - 1, y, "WALL_CAP");
  }
  fill(decor, 12, 16, 14, 17, "WELCOME_MAT");

  // Private Meeting Room A glass walls (x = 18..24, y = 1..9) with 2-tile sliding door at x = 20..21, y = 9
  for (let y = 1; y <= 9; y++) set(walls, 18, y, "GLASS_V");
  for (let x = 18; x <= 24; x++) {
    if (x === 20 || x === 21) continue;
    set(walls, x, 9, "GLASS_H");
  }

  // ---------- 3. Furniture (every area has matching furniture; every chair faces a desk/table) ----------

  // Meeting Room A (NE, 6 seats): 3×2 conference table + 3 north chairs facing down + 3 south chairs facing up
  set(furniture, 20, 4, "MEET_TL");
  set(furniture, 21, 4, "MEET_TM");
  set(furniture, 22, 4, "MEET_TR");
  set(furniture, 20, 5, "MEET_BL");
  set(furniture, 21, 5, "MEET_BM");
  set(furniture, 22, 5, "MEET_BR");
  for (const cx of [20, 21, 22]) {
    set(chairs, cx, 3, "CHAIR_WOOD_D"); // north side -> avatar sits behind table
    set(chairs, cx, 6, "CHAIR_WOOD_U"); // south side -> avatar sits in front of table
  }
  set(furniture, 19, 1, "PLANT_A");
  set(furniture, 24, 1, "PLANT_B");
  set(furniture, 19, 7, "LAMP_STAND");
  set(furniture, 24, 7, "SHELF_L");

  // Team Area 1: Engineering (NW, x=1..7, y=1..8) — server racks, bookshelf, low partition, 6 dual-monitor seats
  rug(2, 3, 6, 7, "RUG_GREEN");
  set(furniture, 1, 1, "PROP_SERVER_RACK");
  set(furniture, 2, 1, "PROP_SERVER_RACK");
  set(furniture, 3, 1, "SHELF_L");
  set(furniture, 7, 1, "PLANT_A");
  // Row 1 desks (y=3) + tucked chairs (y=4)
  set(furniture, 2, 3, "DESK_DUAL_MON");
  set(furniture, 3, 3, "DESK_L_MON");
  set(furniture, 4, 3, "DESK_M_LAPTOP");
  for (const cx of [2, 3, 4]) set(chairs, cx, 4, "CHAIR_MOD_U");
  // Row 2 desks (y=6) + tucked chairs (y=7)
  set(furniture, 2, 6, "DESK_DUAL_MON");
  set(furniture, 3, 6, "DESK_M_LAPTOP");
  set(furniture, 4, 6, "DESK_R_NOTE");
  for (const cx of [2, 3, 4]) set(chairs, cx, 7, "CHAIR_MOD_U");
  set(furniture, 6, 3, "LAMP_STAND");
  set(furniture, 6, 6, "PLANT_B");
  // Low partition separating Engineering from corridor (y=8, doorway at x=6..7)
  for (let x = 1; x <= 5; x++) set(furniture, x, 8, "DIVIDER_BLUE");

  // Team Area 2: Design (SW, x=1..7, y=11..16) — studio easels, tablet desks, bookshelf, low partition
  rug(2, 12, 6, 15, "RUG_RUST");
  for (let x = 1; x <= 5; x++) set(furniture, x, 11, "DIVIDER_RUST");
  set(furniture, 1, 12, "PROP_EASEL");
  set(furniture, 6, 12, "PROP_EASEL");
  set(furniture, 2, 13, "DESK_TABLET");
  set(furniture, 3, 13, "DESK_R_NOTE");
  set(furniture, 4, 13, "DESK_TABLET");
  for (const cx of [2, 3, 4]) set(chairs, cx, 14, "CHAIR_MOD_U");
  set(furniture, 1, 16, "SHELF_L");
  set(furniture, 6, 15, "LAMP_STAND");
  set(furniture, 7, 16, "PLANT_B");

  // Central Lounge (Center, x=10..16, y=2..9) — warm woven rug, facing sofas, coffee table, flanking chairs
  rug(10, 3, 16, 8, "RUG_GOLD");
  set(furniture, 11, 1, "SHELF_M");
  set(furniture, 12, 1, "SHELF_L");
  set(furniture, 15, 1, "PLANT_A");
  set(furniture, 12, 4, "SOFA_RUST_L");
  set(furniture, 13, 4, "SOFA_RUST_M");
  set(furniture, 14, 4, "SOFA_RUST_R");
  set(furniture, 13, 6, "ROUND_TABLE");
  set(chairs, 12, 6, "CHAIR_WOOD_R"); // faces right toward coffee table
  set(chairs, 14, 6, "CHAIR_WOOD_L"); // faces left toward coffee table
  set(furniture, 12, 8, "SOFA_GREEN_L");
  set(furniture, 13, 8, "SOFA_GREEN_M");
  set(furniture, 14, 8, "SOFA_GREEN_R");
  set(furniture, 10, 3, "LAMP_STAND");
  set(furniture, 16, 3, "PLANT_B");
  set(furniture, 16, 8, "LAMP_STAND");

  // Reception (South-Center, x=10..16, y=12..16) — leads straight north into Central Lounge
  set(furniture, 10, 13, "DESK_PLAIN_L");
  set(furniture, 11, 13, "DESK_PLAIN_M");
  set(furniture, 12, 13, "DESK_PLAIN_R");
  set(chairs, 11, 12, "CHAIR_MOD_D"); // receptionist chair facing south behind desk
  set(furniture, 9, 13, "PLANT_B");
  set(furniture, 16, 15, "PLANT_A");

  // Coffee Bar & Bistro (SE, x=19..24, y=12..16) — espresso counter, water cooler, bistro table + facing chairs
  set(furniture, 19, 12, "PROP_WATER_COOLER");
  set(furniture, 20, 12, "COUNTER_COFFEE");
  set(furniture, 21, 12, "COUNTER_SINK");
  set(furniture, 22, 12, "COUNTER_PLATES");
  set(furniture, 23, 12, "COUNTER_M");
  set(furniture, 24, 12, "COUNTER_COFFEE");
  set(furniture, 21, 15, "ROUND_TABLE");
  set(chairs, 20, 15, "CHAIR_WOOD_R"); // faces right toward bistro table
  set(chairs, 22, 15, "CHAIR_WOOD_L"); // faces left toward bistro table
  set(furniture, 19, 16, "LAMP_STAND");
  set(furniture, 24, 16, "PLANT_A");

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
    nextlayerid: 11,
    nextobjectid: 12,
    tilesets: [
      {
        firstgid: 1,
        name: "office-v2",
        image: "../../apps/web/public/assets/office-tiles.png",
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
          rectObj(1, "Meeting room A", 19, 1, 24, 8, {
            areaId: "room-a",
            private: true,
            spaceType: "meeting_small",
            accent: "#1d4ed8",
          }),
          rectObj(2, "Engineering", 1, 1, 7, 8, {
            areaId: "open",
            private: false,
            spaceType: "team",
            accent: "#2f6fed",
          }),
          rectObj(3, "Design", 1, 11, 7, 16, {
            areaId: "open",
            private: false,
            spaceType: "team",
            accent: "#c66527",
          }),
          rectObj(4, "Central Lounge", 10, 2, 16, 9, {
            areaId: "open",
            private: false,
            spaceType: "lounge",
            accent: "#947738",
          }),
          rectObj(5, "Coffee Bar", 19, 12, 24, 16, {
            areaId: "open",
            private: false,
            spaceType: "cafeteria",
            accent: "#947738",
          }),
          rectObj(6, "Reception", 10, 12, 16, 16, {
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
          rectObj(7, "Room A door", 20, 9, 21, 9, {
            areaId: "room-a",
          }),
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
            id: 8,
            name: "spawn",
            type: "",
            x: 13.5 * T,
            y: 15.5 * T,
            width: 0,
            height: 0,
            point: true,
            rotation: 0,
            visible: true,
          },
        ],
      },
      buildSeatsObjectGroup({
        W,
        H,
        T,
        IDX,
        chairs,
        furniture,
        walls,
        areas: [
          rectObj(1, "Meeting room A", 19, 1, 24, 8, {
            areaId: "room-a",
            private: true,
            spaceType: "meeting_small",
            accent: "#1d4ed8",
          }),
          rectObj(2, "Engineering", 1, 1, 7, 8, {
            areaId: "open",
            private: false,
            spaceType: "team",
            accent: "#2f6fed",
          }),
          rectObj(3, "Design", 1, 11, 7, 16, {
            areaId: "open",
            private: false,
            spaceType: "team",
            accent: "#c66527",
          }),
          rectObj(4, "Central Lounge", 10, 2, 16, 9, {
            areaId: "open",
            private: false,
            spaceType: "lounge",
            accent: "#947738",
          }),
          rectObj(5, "Coffee Bar", 19, 12, 24, 16, {
            areaId: "open",
            private: false,
            spaceType: "cafeteria",
            accent: "#947738",
          }),
          rectObj(6, "Reception", 10, 12, 16, 16, {
            areaId: "open",
            private: false,
            spaceType: "reception",
            accent: "#5b4128",
          }),
        ],
      }),
      buildObjectsObjectGroup({
        W,
        H,
        T,
        IDX,
        furniture,
        walls,
        areas: [
          rectObj(1, "Meeting room A", 19, 1, 24, 8, {
            areaId: "room-a",
            private: true,
            spaceType: "meeting_small",
            accent: "#1d4ed8",
          }),
        ],
        petTile: { tx: 13, ty: 10 },
        extras: [
          {
            id: "tv-lounge",
            kind: "tv",
            label: "Lounge TV",
            tx: 13,
            ty: 1,
            approach: { tx: 13, ty: 2 },
          },
          {
            id: "speaker-lounge",
            kind: "speaker",
            label: "Lounge Speaker",
            tx: 15,
            ty: 3,
            approach: { tx: 15, ty: 4 },
          },
          {
            id: "arcade-lounge",
            kind: "arcade",
            label: "Arcade Corner",
            tx: 10,
            ty: 8,
            approach: { tx: 11, ty: 8 },
          },
          {
            id: "gong-reception",
            kind: "gong",
            label: "Celebration Gong",
            tx: 15,
            ty: 13,
            approach: { tx: 15, ty: 14 },
          },
          {
            id: "pet-pip",
            kind: "pet",
            label: "Pip (Office Budgie)",
            tx: 18,
            ty: 14,
            approach: { tx: 18, ty: 14 },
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
  // Draw closed glass door in Room A doorway
  blitTile(IDX.DOOR_CLOSED_L, 20, 9);
  blitTile(IDX.DOOR_CLOSED_R, 21, 9);

  writeFileSync(PREVIEW_OUT, encodePng(outW, outH, out));
}

const mapJson = buildStudioMap();
writeFileSync(MAP_OUT, JSON.stringify(mapJson));
renderRealPreview(mapJson);
console.log(`Built Studio map ${W}x${H} (${W * T}x${H * T}px) -> ${MAP_OUT}`);
console.log(`Rendered real Studio preview PNG -> ${PREVIEW_OUT}`);
