// Generates the office map (Tiled JSON), the tileset PNG and the avatar spritesheet.
// All art is drawn by this script, so it is original work (CC0). Run: pnpm --filter @nearspace/shared assets
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const MAP_OUT = resolve(here, "../src/map/office.json");
const WEB_ASSETS = resolve(here, "../../../apps/web/public/assets");

const T = 32;
const W = 48;
const H = 32;

// ---------- PNG writer (RGBA, no dependencies) ----------
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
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
function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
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

class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = Buffer.alloc(w * h * 4);
  }
  set(x, y, [r, g, b, a = 255]) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.px[i] = r;
    this.px[i + 1] = g;
    this.px[i + 2] = b;
    this.px[i + 3] = a;
  }
  rect(x, y, w, h, c) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  ellipse(cx, cy, rx, ry, c) {
    for (let j = -ry; j <= ry; j++)
      for (let i = -rx; i <= rx; i++)
        if ((i * i) / (rx * rx) + (j * j) / (ry * ry) <= 1) this.set(cx + i, cy + j, c);
  }
}

const hex = (s) => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
];

// ---------- Tileset ----------
// ids (1-based in the map): see TILE below.
const TILE = {
  FLOOR: 1,
  WALL: 2,
  DESK: 3,
  SOFA: 4,
  TABLE: 5,
  PLANT: 6,
  RUG: 7,
  MEETING: 8,
  DOOR: 9,
  MAT: 10,
};
const TILE_COUNT = 10;

function drawTile(c, id) {
  const ox = (id - 1) * T;
  const fill = (col) => c.rect(ox, 0, T, T, hex(col));
  const border = (col) => {
    c.rect(ox, 0, T, 1, hex(col));
    c.rect(ox, 0, 1, T, hex(col));
  };
  switch (id) {
    case TILE.FLOOR:
      fill("#e9e6df");
      border("#dedad1");
      break;
    case TILE.WALL:
      fill("#4a5160");
      c.rect(ox, 0, T, 4, hex("#69728a"));
      c.rect(ox, T - 3, T, 3, hex("#363c48"));
      break;
    case TILE.DESK:
      fill("#e9e6df");
      c.rect(ox + 1, 3, T - 2, T - 6, hex("#b98a56"));
      c.rect(ox + 1, 3, T - 2, 2, hex("#cfa06b"));
      c.rect(ox + 9, 8, 14, 9, hex("#2f3542")); // monitor
      c.rect(ox + 10, 9, 12, 7, hex("#7fb6ff"));
      c.rect(ox + 14, 17, 4, 3, hex("#2f3542"));
      break;
    case TILE.SOFA:
      fill("#e9e6df");
      c.rect(ox, 4, T, T - 8, hex("#2f8f8b"));
      c.rect(ox, 4, T, 8, hex("#247571"));
      c.rect(ox + 2, 14, T - 4, 12, hex("#3aa8a3"));
      break;
    case TILE.TABLE:
      fill("#ddd0bf");
      c.ellipse(ox + 16, 16, 13, 13, hex("#a8794a"));
      c.ellipse(ox + 16, 16, 10, 10, hex("#c18f5c"));
      break;
    case TILE.PLANT:
      fill("#e9e6df");
      c.rect(ox + 10, 20, 12, 9, hex("#a0603a"));
      c.ellipse(ox + 16, 13, 10, 10, hex("#3f8f4f"));
      c.ellipse(ox + 12, 10, 5, 5, hex("#58b06a"));
      break;
    case TILE.RUG:
      fill("#d9b9a0");
      border("#cba78d");
      c.rect(ox + 12, 12, 8, 8, hex("#c89f83"));
      break;
    case TILE.MEETING:
      fill("#cfd8e6");
      border("#c3cddd");
      break;
    case TILE.DOOR:
      fill("#e1c9a0");
      c.rect(ox, 0, T, 2, hex("#8a6a3f"));
      c.rect(ox, T - 2, T, 2, hex("#8a6a3f"));
      c.rect(ox + 15, 0, 2, T, hex("#cfb283"));
      break;
    case TILE.MAT:
      fill("#6b7280");
      for (let i = 0; i < T; i += 6) c.rect(ox, i, T, 2, hex("#7c8493"));
      break;
  }
}

function buildTileset() {
  const c = new Canvas(T * TILE_COUNT, T);
  for (let id = 1; id <= TILE_COUNT; id++) drawTile(c, id);
  return encodePng(c.w, c.h, c.px);
}

// ---------- Map ----------
function buildMap() {
  const floor = new Array(W * H).fill(TILE.FLOOR);
  const walls = new Array(W * H).fill(0);
  const furniture = new Array(W * H).fill(0);
  const at = (x, y) => y * W + x;
  const fillRect = (arr, x0, y0, x1, y1, id) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) arr[at(x, y)] = id;
  };

  // Outer walls.
  fillRect(walls, 0, 0, W - 1, 0, TILE.WALL);
  fillRect(walls, 0, H - 1, W - 1, H - 1, TILE.WALL);
  fillRect(walls, 0, 0, 0, H - 1, TILE.WALL);
  fillRect(walls, W - 1, 0, W - 1, H - 1, TILE.WALL);

  // Entrance gap in the bottom wall, with a mat.
  for (let x = 22; x <= 25; x++) walls[at(x, H - 1)] = 0;
  fillRect(floor, 21, 29, 26, 30, TILE.MAT);
  fillRect(floor, 22, H - 1, 25, H - 1, TILE.MAT);

  // Meeting rooms (top right). Walls at x=29, 37, 47(outer); bottom wall at y=9.
  fillRect(walls, 29, 0, 29, 9, TILE.WALL);
  fillRect(walls, 37, 0, 37, 9, TILE.WALL);
  fillRect(walls, 29, 9, 47, 9, TILE.WALL);
  fillRect(floor, 30, 1, 36, 8, TILE.MEETING);
  fillRect(floor, 38, 1, 46, 8, TILE.MEETING);
  // Doors (2 tiles wide, walkable).
  for (const x of [32, 33, 41, 42]) {
    walls[at(x, 9)] = 0;
    floor[at(x, 9)] = TILE.DOOR;
  }
  // Meeting tables.
  fillRect(furniture, 32, 4, 34, 5, TILE.TABLE);
  fillRect(furniture, 41, 4, 43, 5, TILE.TABLE);

  // Open desks (left): two rows of four 3x2 desks.
  for (const y of [4, 12]) {
    for (const x of [4, 10, 16, 22]) fillRect(furniture, x, y, x + 2, y + 1, TILE.DESK);
  }

  // Lounge (bottom right).
  fillRect(floor, 30, 17, 45, 28, TILE.RUG);
  fillRect(furniture, 32, 18, 37, 18, TILE.SOFA);
  fillRect(furniture, 40, 20, 40, 25, TILE.SOFA);
  fillRect(furniture, 34, 22, 35, 23, TILE.TABLE);
  for (const [x, y] of [
    [31, 18],
    [44, 18],
    [31, 27],
    [44, 27],
    [2, 2],
    [27, 2],
    [2, 29],
    [18, 29],
  ])
    furniture[at(x, y)] = TILE.PLANT;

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
    version: "1.10",
    nextlayerid: 6,
    nextobjectid: 10,
    tilesets: [
      {
        firstgid: 1,
        name: "office",
        image: "tileset.png",
        imagewidth: T * TILE_COUNT,
        imageheight: T,
        tilewidth: T,
        tileheight: T,
        tilecount: TILE_COUNT,
        columns: TILE_COUNT,
        margin: 0,
        spacing: 0,
      },
    ],
    layers: [
      tileLayer(1, "floor", floor),
      tileLayer(2, "walls", walls),
      tileLayer(3, "furniture", furniture),
      {
        id: 4,
        name: "areas",
        type: "objectgroup",
        draworder: "topdown",
        opacity: 1,
        visible: true,
        x: 0,
        y: 0,
        objects: [
          // Private rooms: media is only shared inside these rectangles.
          rectObj(1, "Meeting room A", 30, 1, 36, 8, { areaId: "room-a", private: true }),
          rectObj(2, "Meeting room B", 38, 1, 46, 8, { areaId: "room-b", private: true }),
          // Labels only (all part of the open floor).
          rectObj(3, "Open desks", 1, 1, 28, 16, { areaId: "open", private: false }),
          rectObj(4, "Lounge", 30, 17, 46, 30, { areaId: "open", private: false }),
          rectObj(5, "Entrance", 18, 26, 28, 30, { areaId: "open", private: false }),
        ],
      },
      {
        id: 5,
        name: "spawn",
        type: "objectgroup",
        draworder: "topdown",
        opacity: 1,
        visible: true,
        x: 0,
        y: 0,
        objects: [
          {
            id: 6,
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

// ---------- Avatars ----------
const AVATARS = [
  { shirt: "#e5484d", hair: "#2b1d16", skin: "#f1c9a5" },
  { shirt: "#3b82f6", hair: "#6b3f1d", skin: "#e0ac82" },
  { shirt: "#22a06b", hair: "#111111", skin: "#a96b45" },
  { shirt: "#f5a524", hair: "#c9a227", skin: "#f6d6bd" },
  { shirt: "#8b5cf6", hair: "#2b1d16", skin: "#8d5a3b" },
  { shirt: "#ec4899", hair: "#5b2a86", skin: "#f1c9a5" },
  { shirt: "#14b8a6", hair: "#8b8b8b", skin: "#e0ac82" },
  { shirt: "#64748b", hair: "#3a2412", skin: "#d49a70" },
];
const FRAMES = 3; // idle, step A, step B
const DIRS = ["down", "left", "right", "up"]; // sheet row order

function drawAvatarFrame(c, ox, oy, a, dir, step) {
  const shirt = hex(a.shirt);
  const hair = hex(a.hair);
  const skin = hex(a.skin);
  const dark = [40, 40, 48];
  c.ellipse(ox + 16, oy + 28, 9, 3, [0, 0, 0, 55]); // shadow
  // legs
  const l = step === 1 ? 1 : 0;
  const r = step === 2 ? 1 : 0;
  c.rect(ox + 11, oy + 23 - l, 4, 5 + l, dark);
  c.rect(ox + 17, oy + 23 - r, 4, 5 + r, dark);
  // body
  c.rect(ox + 9, oy + 14, 14, 11, shirt);
  c.rect(ox + 9, oy + 14, 14, 2, [255, 255, 255, 40]);
  if (dir === "left" || dir === "right") {
    c.rect(ox + (dir === "left" ? 7 : 23), oy + 15, 2, 8, shirt);
  } else {
    c.rect(ox + 7, oy + 15, 2, 8, shirt);
    c.rect(ox + 23, oy + 15, 2, 8, shirt);
  }
  // head
  c.ellipse(ox + 16, oy + 9, 7, 7, skin);
  // hair
  if (dir === "up") {
    c.ellipse(ox + 16, oy + 9, 7, 7, hair);
  } else {
    c.rect(ox + 9, oy + 2, 14, 5, hair);
    c.rect(ox + 9, oy + 2, 2, 8, hair);
    c.rect(ox + 21, oy + 2, 2, 8, hair);
  }
  // eyes
  if (dir === "down") {
    c.rect(ox + 12, oy + 10, 2, 2, dark);
    c.rect(ox + 18, oy + 10, 2, 2, dark);
  } else if (dir === "left") {
    c.rect(ox + 10, oy + 10, 2, 2, dark);
    c.rect(ox + 15, oy + 10, 2, 2, dark);
  } else if (dir === "right") {
    c.rect(ox + 15, oy + 10, 2, 2, dark);
    c.rect(ox + 20, oy + 10, 2, 2, dark);
  }
}

function buildAvatars() {
  const c = new Canvas(AVATARS.length * FRAMES * T, DIRS.length * T);
  AVATARS.forEach((a, ai) =>
    DIRS.forEach((dir, di) => {
      for (let f = 0; f < FRAMES; f++) drawAvatarFrame(c, (ai * FRAMES + f) * T, di * T, a, dir, f);
    }),
  );
  return encodePng(c.w, c.h, c.px);
}

mkdirSync(dirname(MAP_OUT), { recursive: true });
mkdirSync(WEB_ASSETS, { recursive: true });
writeFileSync(MAP_OUT, JSON.stringify(buildMap()) + "\n");
writeFileSync(resolve(WEB_ASSETS, "tileset.png"), buildTileset());
writeFileSync(resolve(WEB_ASSETS, "avatars.png"), buildAvatars());
console.log(`map ${W}x${H}, ${AVATARS.length} avatars written`);
