// Builds cohesive v2 office art (32×32 = integer 2× scale of 16×16 pixel grid):
//  - Base furniture/props extracted directly from Kenney's CC0 Roguelike Indoor pack (16×16, 1px margin)
//  - Missing modern office tiles (monitors, laptops, whiteboards, glass walls, office doors, windows,
//    coffee machine, reception sign, wood/slate/studio floors, soft shadows) drawn on the exact same
//    16×16 grid using Kenney's palette & warm shading, then scaled 2× (nearest-neighbor).
//  - 14 avatars (4 directions × 16 frames: idle, walk, talk, and emotes), 16×16 → 32×32.
//    Packed as 16 frame columns by 56 avatar-direction rows (512×1792 px).
//
// Run: node assets/scripts/build-assets.mjs (or pnpm assets:build)

import { copyFileSync, existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const KENNEY_PATH = resolve(here, "../source/kenney-indoor/roguelikeIndoor_transparent.png");
const REFINED_TILES_PATH = resolve(here, "../source/office-tiles.png");
const OUT_DIR = resolve(here, "../../apps/web/public/assets");
const TILES_META_OUT = resolve(here, "../maps/tiles.json");

// ---------- Zero-dependency PNG decoder/encoder ----------
function decodePng(buf) {
  let off = 8;
  let w = 0,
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
    } else if (type === "IDAT") {
      idat.push(data);
    }
    off += 12 + len;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 0;
  if (!bpp) throw new Error(`Unsupported PNG color type ${ct}`);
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

// ---------- Pixel canvas (16×16 logical grid, alpha compositing, integer 2× output) ----------
const hex = (s, a = 255) => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
  a,
];

class Sprite16 {
  constructor() {
    this.px = Buffer.alloc(16 * 16 * 4);
  }
  set(x, y, c) {
    if (x < 0 || y < 0 || x >= 16 || y >= 16) return;
    const i = (y * 16 + x) * 4;
    const sa = c[3] ?? 255;
    if (sa === 0) return;
    if (sa === 255 || this.px[i + 3] === 0) {
      this.px[i] = c[0];
      this.px[i + 1] = c[1];
      this.px[i + 2] = c[2];
      this.px[i + 3] = sa;
    } else {
      const a = sa / 255;
      const ia = 1 - a;
      this.px[i] = Math.round(c[0] * a + this.px[i] * ia);
      this.px[i + 1] = Math.round(c[1] * a + this.px[i + 1] * ia);
      this.px[i + 2] = Math.round(c[2] * a + this.px[i + 2] * ia);
      this.px[i + 3] = Math.min(255, Math.round(sa + this.px[i + 3] * ia));
    }
  }
  rect(x, y, w, h, c) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  hline(x, y, w, c) {
    this.rect(x, y, w, 1, c);
  }
  vline(x, y, h, c) {
    this.rect(x, y, 1, h, c);
  }
  overlay(other) {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const i = (y * 16 + x) * 4;
        if (other.px[i + 3] > 0) {
          this.set(x, y, [other.px[i], other.px[i + 1], other.px[i + 2], other.px[i + 3]]);
        }
      }
    }
  }
  blitInto(dst, dstW, tileX, tileY, scale = 2) {
    const ox = tileX * 16 * scale;
    const oy = tileY * 16 * scale;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const si = (y * 16 + x) * 4;
        const a = this.px[si + 3];
        if (a === 0) continue;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const di = ((oy + y * scale + dy) * dstW + (ox + x * scale + dx)) * 4;
            dst[di] = this.px[si];
            dst[di + 1] = this.px[si + 1];
            dst[di + 2] = this.px[si + 2];
            dst[di + 3] = a;
          }
        }
      }
    }
  }
}

const kenney = decodePng(readFileSync(KENNEY_PATH));
function kenneyTile(col, row) {
  const sp = new Sprite16();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const sx = col * 17 + x;
      const sy = row * 17 + y;
      if (sx >= kenney.w || sy >= kenney.h) continue;
      const si = (sy * kenney.w + sx) * 4;
      if (kenney.px[si + 3] > 0) {
        sp.set(x, y, [kenney.px[si], kenney.px[si + 1], kenney.px[si + 2], kenney.px[si + 3]]);
      }
    }
  }
  return sp;
}

// Kenney-matched palette
const P = {
  woodLight: hex("#d2b28f"),
  woodMid: hex("#c8a480"),
  woodShade: hex("#b98b5e"),
  woodDark: hex("#8f673f"),
  wallTop: hex("#7c7260"),
  wallFace: hex("#ece2cd"),
  wallMid: hex("#dfd4bb"),
  wallTrim: hex("#b4a78c"),
  wallShadow: hex("#8f836c"),
  glassFrame: hex("#6e7a85"),
  glassFrameHi: hex("#8f9daa"),
  glassTint: hex("#b8e0ee", 130),
  glassShine: hex("#e9f8ff", 170),
  glassEdge: hex("#77b5cc", 190),
  dark: hex("#494949"),
  charcoal: hex("#5c5c5c"),
  gray: hex("#757575"),
  silver: hex("#999999"),
  metalLight: hex("#c2c2c2"),
  white: hex("#f7f4ec"),
  screenBg: hex("#2f3c4c"),
  screenBlue: hex("#6aaee8"),
  screenHi: hex("#9fd3f7"),
  screenGreen: hex("#4ba86d"),
  rust: hex("#c66527"),
  rustDark: hex("#a35422"),
  sage: hex("#4ba86d"),
  sageDark: hex("#409c62"),
  amber: hex("#e4b357"),
  cream: hex("#fff4c9"),
  coffee: hex("#6b4428"),
  shadow: hex("#3a2d1f", 58),
  shadowSoft: hex("#3a2d1f", 34),
};

// ---------- Calm floor generators (3 themes — zero brick, zero harsh seams) ----------
function floorPlanks(base, alt, seam, knot) {
  const s = new Sprite16();
  s.rect(0, 0, 16, 16, hex(base));
  // Wide 8px calm Scandinavian oak planks (not 4px bricks!)
  s.rect(0, 8, 16, 8, hex(alt));
  s.hline(0, 7, 16, hex(seam));
  s.hline(0, 15, 16, hex(seam));
  // Subtle staggered plank end-joint
  s.vline(11, 0, 7, hex(seam));
  s.vline(4, 8, 7, hex(seam));
  // Very subtle wood grain highlights
  s.hline(2, 3, 4, hex(knot));
  s.hline(9, 11, 5, hex(knot));
  return s;
}

function floorStone(base, alt, grout, speck) {
  const s = new Sprite16();
  s.rect(0, 0, 16, 16, hex(base));
  s.rect(1, 1, 14, 14, hex(alt));
  // Hairline perimeter grout
  s.hline(0, 15, 16, hex(grout));
  s.vline(15, 0, 16, hex(grout));
  // Ultra-subtle stone/carpet texture flecks
  s.set(4, 5, hex(speck));
  s.set(11, 10, hex(speck));
  return s;
}

function floorCarpet(base, weave, fleck) {
  const s = new Sprite16();
  s.rect(0, 0, 16, 16, hex(base));
  for (let y = 0; y < 16; y += 4) {
    for (let x = y % 8 === 0 ? 0 : 2; x < 16; x += 4) {
      s.set(x, y, hex(weave));
    }
  }
  s.set(3, 7, hex(fleck));
  s.set(12, 13, hex(fleck));
  return s;
}

// ---------- Team-specific workstation overlays & props (16×16 Kenney-compatible palette) ----------
function dualMonitorOverlay() {
  const s = new Sprite16();
  // Left & right monitor stands
  s.rect(3, 6, 3, 2, P.charcoal);
  s.rect(10, 6, 3, 2, P.charcoal);
  // Dual dark bezels
  s.rect(1, 1, 6, 5, P.dark);
  s.rect(2, 2, 4, 3, P.screenBg);
  s.hline(2, 2, 3, P.screenGreen);
  s.hline(2, 3, 4, P.screenBlue);
  s.rect(9, 1, 6, 5, P.dark);
  s.rect(10, 2, 4, 3, P.screenBg);
  s.hline(10, 2, 4, P.screenBlue);
  s.hline(10, 4, 3, P.amber);
  // Mechanical keyboard + mouse
  s.rect(4, 9, 7, 2, P.charcoal);
  s.hline(5, 9, 5, P.metalLight);
  s.rect(12, 9, 2, 2, P.white);
  return s;
}

function designTabletOverlay() {
  const s = new Sprite16();
  // Drawing tablet + colorful UI mockup
  s.rect(2, 2, 9, 7, P.dark);
  s.rect(3, 3, 7, 5, P.white);
  s.rect(4, 4, 3, 2, P.rust);
  s.rect(7, 4, 2, 3, P.screenBlue);
  s.hline(4, 7, 5, P.amber);
  // Stylus + color swatch fan
  s.vline(12, 3, 5, P.charcoal);
  s.set(12, 2, P.rust);
  s.rect(13, 8, 2, 2, P.sage);
  s.rect(11, 10, 2, 2, P.amber);
  return s;
}

function officeSwivelChair(dir) {
  const s = new Sprite16();
  // Soft shadow underneath chair
  s.rect(3, 12, 10, 3, P.shadowSoft);
  if (dir === "u") {
    // Tucked slightly upward toward the desk edge!
    s.rect(4, 1, 8, 6, P.charcoal);
    s.rect(5, 2, 6, 4, hex("#526072"));
    // Curved backrest
    s.rect(3, 6, 10, 4, P.dark);
    s.rect(4, 7, 8, 2, hex("#3e4a59"));
    // Armrests
    s.rect(3, 2, 1, 5, P.dark);
    s.rect(12, 2, 1, 5, P.dark);
    // Caster base peeking below
    s.hline(5, 11, 6, P.gray);
  } else if (dir === "d") {
    s.rect(3, 3, 10, 4, P.dark);
    s.rect(4, 4, 8, 2, hex("#3e4a59"));
    s.rect(4, 7, 8, 5, P.charcoal);
    s.rect(5, 7, 6, 4, hex("#526072"));
    s.rect(3, 7, 1, 4, P.dark);
    s.rect(12, 7, 1, 4, P.dark);
  } else if (dir === "r") {
    s.rect(3, 3, 4, 10, P.dark);
    s.rect(7, 4, 6, 8, P.charcoal);
    s.rect(7, 5, 5, 6, hex("#526072"));
  } else {
    s.rect(9, 3, 4, 10, P.dark);
    s.rect(3, 4, 6, 8, P.charcoal);
    s.rect(4, 5, 5, 6, hex("#526072"));
  }
  return s;
}

function serverRackTile() {
  const s = new Sprite16();
  s.rect(2, 13, 12, 2, P.shadow);
  s.rect(3, 1, 10, 13, P.dark);
  s.rect(4, 2, 8, 11, hex("#2b323c"));
  for (const ry of [3, 6, 9]) {
    s.hline(5, ry, 6, P.charcoal);
    s.set(5, ry + 1, P.screenGreen);
    s.set(7, ry + 1, P.screenBlue);
    s.set(10, ry + 1, P.amber);
  }
  s.hline(3, 1, 10, P.gray);
  return s;
}

function designEaselTile() {
  const s = new Sprite16();
  s.rect(3, 13, 10, 2, P.shadow);
  // Wooden tripod legs
  s.vline(4, 9, 5, P.woodDark);
  s.vline(11, 9, 5, P.woodDark);
  s.vline(8, 1, 13, P.woodMid);
  // Canvas frame with colorful layout sketch
  s.rect(3, 2, 10, 8, P.woodDark);
  s.rect(4, 3, 8, 6, P.white);
  s.rect(5, 4, 3, 2, P.rust);
  s.rect(9, 4, 2, 4, P.screenBlue);
  s.hline(5, 7, 3, P.sage);
  return s;
}

function kanbanBoardTile() {
  const s = new Sprite16();
  s.rect(2, 13, 12, 2, P.shadow);
  // Rolling metal frame
  s.vline(2, 2, 12, P.gray);
  s.vline(13, 2, 12, P.gray);
  s.hline(2, 12, 12, P.charcoal);
  // Whiteboard surface with 3 kanban columns
  s.rect(3, 2, 10, 9, P.white);
  s.rect(4, 3, 2, 2, P.amber);
  s.rect(4, 6, 2, 2, P.amber);
  s.rect(7, 3, 2, 2, P.screenBlue);
  s.rect(7, 6, 2, 2, P.rust);
  s.rect(10, 3, 2, 2, P.sage);
  s.rect(10, 6, 2, 2, P.sage);
  return s;
}

function waterCoolerTile() {
  const s = new Sprite16();
  s.rect(4, 13, 8, 2, P.shadow);
  // White dispenser body
  s.rect(4, 6, 8, 8, P.white);
  s.hline(4, 6, 8, P.metalLight);
  s.rect(5, 8, 6, 2, P.silver);
  s.set(6, 9, P.screenBlue);
  s.set(9, 9, P.rust);
  // Translucent blue water jug on top
  s.rect(5, 1, 6, 5, hex("#7cc4ea"));
  s.rect(6, 2, 4, 3, hex("#b6e3fa"));
  s.hline(6, 1, 4, hex("#e3f5ff"));
  return s;
}

// ---------- Custom modern-office tiles matching Kenney's 16×16 grid & shading ----------
function monitorOverlay() {
  const s = new Sprite16();
  // Stand + shadow
  s.rect(6, 7, 4, 2, P.shadow);
  s.rect(6, 5, 4, 2, P.charcoal);
  // Screen bezel
  s.rect(3, 0, 10, 6, P.dark);
  s.rect(4, 1, 8, 4, P.screenBg);
  s.hline(4, 1, 5, P.screenBlue);
  s.hline(4, 2, 7, P.screenBlue);
  s.hline(4, 3, 4, P.screenGreen);
  s.set(10, 1, P.screenHi);
  // Keyboard + mouse
  s.rect(4, 9, 6, 2, P.metalLight);
  s.hline(4, 10, 6, P.gray);
  s.set(12, 9, P.white);
  s.set(12, 10, P.silver);
  return s;
}

function laptopAndMugOverlay() {
  const s = new Sprite16();
  s.rect(3, 3, 8, 5, P.charcoal);
  s.rect(4, 4, 6, 3, P.screenBlue);
  s.set(5, 4, P.screenHi);
  s.rect(2, 8, 10, 2, P.metalLight);
  s.hline(2, 9, 10, P.gray);
  // Warm ceramic coffee mug
  s.rect(12, 5, 2, 3, P.white);
  s.hline(12, 5, 2, P.coffee);
  s.set(14, 6, P.white);
  return s;
}

function notebookAndLampOverlay() {
  const s = new Sprite16();
  // Open notebook
  s.rect(4, 6, 7, 5, P.rust);
  s.rect(5, 7, 2, 3, P.white);
  s.rect(8, 7, 2, 3, P.white);
  // Desk lamp
  s.rect(12, 2, 2, 2, P.amber);
  s.hline(12, 1, 2, P.cream);
  s.vline(13, 4, 3, P.charcoal);
  s.hline(12, 7, 3, P.charcoal);
  // Sticky note
  s.rect(2, 4, 2, 2, P.cream);
  return s;
}

function makeDeskWith(kenneyCol, kenneyRow, overlay) {
  const base = kenneyTile(kenneyCol, kenneyRow);
  base.overlay(overlay);
  return base;
}

function wallSolid(top = "#6e6556", face = "#ece2cd", trim = "#b4a78c") {
  const s = new Sprite16();
  s.rect(0, 0, 16, 4, hex(top));
  s.hline(0, 3, 16, hex("#595144"));
  s.rect(0, 4, 16, 9, hex(face));
  s.hline(0, 4, 16, hex("#f6efe0"));
  s.rect(0, 13, 16, 2, hex(trim));
  s.hline(0, 15, 16, P.woodDark);
  return s;
}

function wallCap(col = "#6e6556", rim = "#8a7f6d") {
  const s = new Sprite16();
  s.rect(0, 0, 16, 16, hex(col));
  s.hline(0, 0, 16, hex(rim));
  s.hline(0, 15, 16, hex("#524a3e"));
  return s;
}

function windowWall() {
  const s = wallSolid();
  // Mullioned daylight window overlooking warm sky
  s.rect(2, 5, 12, 7, P.woodDark);
  s.rect(3, 6, 10, 5, hex("#9fd4ee"));
  s.rect(3, 6, 10, 2, hex("#c8eaf9"));
  s.hline(4, 7, 3, P.white);
  s.vline(8, 6, 5, P.woodDark);
  s.hline(3, 11, 10, P.woodLight);
  return s;
}

function whiteboardWall(left) {
  const s = wallSolid();
  if (left) {
    s.rect(1, 5, 15, 7, P.silver);
    s.rect(2, 6, 14, 5, P.white);
    s.hline(4, 7, 6, P.screenBlue);
    s.hline(4, 9, 8, P.rust);
    s.rect(12, 7, 3, 3, P.sage);
    s.hline(2, 11, 14, P.metalLight);
  } else {
    s.rect(0, 5, 15, 7, P.silver);
    s.rect(0, 6, 14, 5, P.white);
    s.rect(2, 7, 4, 2, P.amber);
    s.hline(7, 7, 5, P.screenBlue);
    s.hline(2, 10, 9, P.charcoal);
    s.rect(10, 11, 3, 1, P.rust);
    s.hline(0, 11, 14, P.metalLight);
  }
  return s;
}

function glassWallH() {
  const s = new Sprite16();
  // Thin top metal rail + translucent blue glass + bottom sill
  s.rect(0, 0, 16, 2, P.glassFrame);
  s.hline(0, 0, 16, P.glassFrameHi);
  s.rect(0, 2, 16, 11, P.glassTint);
  // Diagonal soft glint
  for (let i = 0; i < 6; i++) {
    s.set(3 + i, 3 + i, P.glassShine);
    s.set(4 + i, 3 + i, P.glassShine);
  }
  s.vline(0, 2, 11, P.glassEdge);
  s.vline(15, 2, 11, P.glassEdge);
  s.rect(0, 13, 16, 3, P.glassFrame);
  s.hline(0, 13, 16, P.glassFrameHi);
  return s;
}

function glassWallV() {
  const s = new Sprite16();
  s.rect(6, 0, 4, 16, P.glassTint);
  s.vline(5, 0, 16, P.glassFrame);
  s.vline(10, 0, 16, P.glassFrame);
  s.vline(7, 0, 16, P.glassShine);
  s.hline(5, 0, 6, P.glassFrameHi);
  return s;
}

function doorTile(open, isLeft) {
  const s = new Sprite16();
  // Doorway frame
  s.rect(0, 0, 16, 2, P.glassFrame);
  s.hline(0, 14, 16, hex("#8f673f", 140));
  if (open) {
    // Sliding glass door tucked cleanly to the side
    if (isLeft) {
      s.rect(0, 2, 3, 12, P.glassTint);
      s.vline(0, 2, 12, P.glassFrame);
      s.vline(3, 2, 12, P.glassFrame);
      s.set(2, 8, P.cream);
    } else {
      s.rect(13, 2, 3, 12, P.glassTint);
      s.vline(12, 2, 12, P.glassFrame);
      s.vline(15, 2, 12, P.glassFrame);
      s.set(13, 8, P.cream);
    }
  } else {
    // Closed double-leaf glass door
    s.rect(0, 2, 16, 12, P.glassTint);
    s.rect(0, 2, 16, 1, P.glassFrameHi);
    s.rect(0, 13, 16, 1, P.glassFrame);
    if (isLeft) {
      s.vline(0, 2, 12, P.glassFrame);
      s.vline(15, 2, 12, P.glassFrameHi);
      s.rect(13, 7, 1, 3, P.amber);
    } else {
      s.vline(0, 2, 12, P.glassFrameHi);
      s.vline(15, 2, 12, P.glassFrame);
      s.rect(2, 7, 1, 3, P.amber);
    }
    for (let i = 0; i < 4; i++) s.set(5 + i, 4 + i, P.glassShine);
  }
  return s;
}

function lowDividerH(accentHex) {
  const s = new Sprite16();
  const ac = hex(accentHex);
  s.rect(0, 11, 16, 3, P.shadowSoft);
  s.rect(0, 6, 16, 6, P.woodDark);
  s.rect(0, 7, 16, 4, P.woodMid);
  s.hline(0, 7, 16, P.woodLight);
  s.hline(0, 6, 16, ac);
  return s;
}

function coffeeMachineOnCounter() {
  const s = kenneyTile(3, 12);
  // Espresso machine body
  s.rect(4, 1, 8, 7, P.charcoal);
  s.rect(5, 2, 6, 2, P.metalLight);
  s.set(6, 2, P.sage);
  s.set(9, 2, P.rust);
  s.rect(6, 5, 4, 2, P.dark);
  s.rect(7, 6, 2, 2, P.white); // mug
  s.hline(7, 6, 2, P.coffee);
  return s;
}

function sofaH(mainHex, hiHex, darkHex, part) {
  const s = new Sprite16();
  const main = hex(mainHex);
  const hi = hex(hiHex);
  const dk = hex(darkHex);
  const outline = P.woodDark;
  // Soft floor shadow
  s.rect(0, 12, 16, 3, P.shadow);
  // Backrest
  s.rect(0, 2, 16, 5, outline);
  s.rect(0, 3, 16, 3, dk);
  s.hline(0, 3, 16, main);
  // Seat cushions
  s.rect(0, 6, 16, 7, outline);
  s.rect(0, 7, 16, 5, main);
  s.hline(0, 7, 16, hi);
  // Cushion seams
  if (part === "m") {
    s.vline(0, 7, 5, dk);
    s.vline(15, 7, 5, dk);
    s.vline(0, 3, 3, outline);
  }
  // Armrests on L / R
  if (part === "l") {
    s.rect(0, 2, 3, 11, outline);
    s.rect(1, 3, 1, 9, dk);
    s.vline(1, 3, 8, hi);
  } else if (part === "r") {
    s.rect(13, 2, 3, 11, outline);
    s.rect(14, 3, 1, 9, dk);
    s.vline(14, 3, 8, hi);
  }
  // Short wood feet
  if (part === "l") s.rect(1, 13, 2, 2, outline);
  if (part === "r") s.rect(13, 13, 2, 2, outline);
  return s;
}

function meetingTableTile(row, col) {
  const s = new Sprite16();
  const isTop = row === 0;
  const isBottom = row === 1;
  const isLeft = col === 0;
  const isRight = col === 2;

  // Soft shadow underneath bottom edge
  if (isBottom) {
    s.rect(isLeft ? 1 : 0, 13, isLeft || isRight ? 15 : 16, 3, P.shadow);
  }

  // Table legs peeking out under bottom corners
  if (isBottom && isLeft) s.rect(2, 12, 2, 3, P.woodDark);
  if (isBottom && isRight) s.rect(12, 12, 2, 3, P.woodDark);

  const x0 = isLeft ? 1 : 0;
  const w = isLeft || isRight ? 15 : 16;
  const y0 = isTop ? 2 : 0;
  const h = isTop ? 14 : 13;

  // Solid outer oak frame
  s.rect(x0, y0, w, h, P.woodDark);
  // Inner tabletop surface
  const ix0 = isLeft ? 2 : 0;
  const iw = isLeft && isRight ? 12 : isLeft || isRight ? 14 : 16;
  const iy0 = isTop ? 3 : 0;
  const ih = isTop ? 13 : 11;
  s.rect(ix0, iy0, iw, ih, P.woodLight);

  // Subtle horizontal oak plank lines + soft highlight on north rim
  if (isTop) {
    s.hline(ix0, 3, iw, P.cream);
    s.hline(ix0, 8, iw, P.woodMid);
    s.hline(ix0, 13, iw, P.woodMid);
  } else {
    s.hline(ix0, 2, iw, P.woodMid);
    s.hline(ix0, 7, iw, P.woodMid);
    // Front thick wood apron
    s.rect(x0, 11, w, 2, P.woodMid);
    s.hline(x0, 12, w, P.woodDark);
  }

  // Continuous subtle centerpiece conference strip / speaker puck + laptop
  if (isTop && col === 0) {
    s.rect(7, 13, 9, 3, hex("#e8e4dc"));
    s.hline(7, 13, 9, P.white);
    // Small open laptop on top-left seat
    s.rect(4, 5, 6, 4, P.charcoal);
    s.rect(5, 6, 4, 2, P.screenBlue);
  } else if (isTop && col === 1) {
    s.rect(0, 13, 16, 3, hex("#e8e4dc"));
    s.hline(0, 13, 16, P.white);
    // Conference mic puck in center seam
    s.rect(6, 14, 4, 2, P.dark);
    s.set(7, 14, P.screenGreen);
  } else if (isTop && col === 2) {
    s.rect(0, 13, 9, 3, hex("#e8e4dc"));
    s.hline(0, 13, 9, P.white);
    // Notepad & coffee cup
    s.rect(6, 5, 5, 4, P.white);
    s.hline(7, 6, 3, P.screenBlue);
    s.rect(3, 6, 2, 2, P.rust);
  } else if (isBottom && col === 0) {
    s.rect(7, 0, 9, 2, hex("#e8e4dc"));
    s.hline(7, 1, 9, P.silver);
  } else if (isBottom && col === 1) {
    s.rect(0, 0, 16, 2, hex("#e8e4dc"));
    s.hline(0, 1, 16, P.silver);
    s.rect(6, 0, 4, 2, P.dark);
    s.set(8, 0, P.screenGreen);
    // Open notebook near bottom-center seat
    s.rect(3, 4, 5, 4, P.amber);
    s.rect(4, 5, 3, 2, P.white);
  } else if (isBottom && col === 2) {
    s.rect(0, 0, 9, 2, hex("#e8e4dc"));
    s.hline(0, 1, 9, P.silver);
  }

  return s;
}

function flatRug(baseHex, borderHex, patternHex, corner) {
  const s = new Sprite16();
  const base = hex(baseHex);
  const border = hex(borderHex);
  const pat = hex(patternHex, 95);
  s.rect(0, 0, 16, 16, base);
  if (corner.includes("t")) s.hline(0, 0, 16, border);
  if (corner.includes("b")) s.hline(0, 15, 16, border);
  if (corner.includes("l")) s.vline(0, 0, 16, border);
  if (corner.includes("r")) s.vline(15, 0, 16, border);
  // Subtle woven linen texture instead of loud polka dots
  for (let y = 2; y < 14; y += 4) {
    s.hline(2, y, 4, pat);
    s.hline(9, y + 2, 4, pat);
  }
  return s;
}

function floorLamp() {
  const s = new Sprite16();
  // Soft shadow + round weighted base
  s.rect(4, 13, 8, 2, P.shadow);
  s.rect(5, 13, 6, 1, P.charcoal);
  s.vline(8, 6, 7, P.charcoal);
  // Warm linen shade + subtle glow
  s.rect(4, 1, 8, 5, P.woodDark);
  s.rect(5, 2, 6, 3, P.cream);
  s.hline(5, 4, 6, P.amber);
  s.rect(3, 4, 10, 3, hex("#ffe6af", 45));
  return s;
}

function receptionDeskTile(part) {
  const s = new Sprite16();
  s.rect(0, 12, 16, 3, P.shadow);
  // Tall front counter with warm oak top & brass accent strip
  s.rect(0, 2, 16, 11, P.woodDark);
  s.rect(0, 3, 16, 3, P.woodLight);
  s.hline(0, 3, 16, P.cream);
  s.rect(0, 6, 16, 6, P.woodMid);
  s.hline(0, 8, 16, P.amber);
  if (part === "m") {
    // Desk bell + guest sign-in pad
    s.rect(5, 4, 3, 1, P.amber);
    s.rect(10, 3, 4, 2, P.white);
  }
  return s;
}

function bookshelfTile() {
  const s = new Sprite16();
  // Tall wooden bookcase with colorful spines (Kenney warm palette)
  s.rect(1, 0, 14, 15, P.woodDark);
  s.rect(2, 1, 12, 13, hex("#6a4a2b"));
  // Shelves
  for (const sy of [5, 9, 13]) s.hline(2, sy, 12, P.woodMid);
  // Book spines row 1
  const books1 = [
    [2, 2, 2, 3, "#c66527"],
    [4, 2, 1, 3, "#e4b357"],
    [6, 2, 2, 3, "#4ba86d"],
    [8, 2, 2, 3, "#2f6fed"],
    [11, 2, 2, 3, "#b56576"],
  ];
  // Book spines row 2
  const books2 = [
    [2, 6, 2, 3, "#5e7488"],
    [5, 6, 2, 3, "#c66527"],
    [7, 6, 1, 3, "#ece2cd"],
    [9, 6, 2, 3, "#4ba86d"],
    [11, 6, 2, 3, "#e4b357"],
  ];
  // Decorative plant + storage box row 3
  s.rect(3, 10, 5, 3, P.wallFace);
  s.rect(10, 11, 3, 2, P.rust);
  s.rect(10, 9, 3, 2, P.sage);
  for (const [x, y, w, h, c] of [...books1, ...books2]) s.rect(x, y, w, h, hex(c));
  return s;
}

function welcomeMat() {
  const s = new Sprite16();
  s.rect(0, 2, 16, 12, hex("#5b616a"));
  s.rect(1, 3, 14, 10, hex("#6a717c"));
  for (let y = 4; y < 12; y += 2) s.hline(2, y, 12, hex("#5f6670"));
  s.hline(2, 3, 12, hex("#7d8591"));
  return s;
}

function softShadowBottom() {
  const s = new Sprite16();
  s.rect(0, 0, 16, 3, hex("#3a2d1f", 48));
  s.rect(0, 3, 16, 2, hex("#3a2d1f", 24));
  return s;
}

// ---------- Build Tileset (ordered atlas: 32×32 tiles, 16 columns) ----------
const TILES = {
  // Row 0: Calm floors (3 themes × 2 variations — warm oak, matte slate, studio linen) + divider + mat + shadow
  FLOOR_WARM_A: floorPlanks("#e3d4bc", "#ddd0b8", "#d2c0a3", "#eadcc6"),
  FLOOR_WARM_B: floorPlanks("#e0d1b9", "#dad0b6", "#cfc0a3", "#e8dac4"),
  FLOOR_SLATE_A: floorStone("#c8ced6", "#c3c9d1", "#b7bec7", "#d3d8df"),
  FLOOR_SLATE_B: floorStone("#c5cbd3", "#c0c6ce", "#b4bbc4", "#cfd5dc"),
  FLOOR_STUDIO_A: floorStone("#eae6de", "#e6e2da", "#dbd6cc", "#f1eee8"),
  FLOOR_STUDIO_B: floorStone("#e7e3db", "#e3dfd7", "#d8d3c9", "#eeebe5"),
  FLOOR_CAFE: floorStone("#e5dac8", "#e0d4c0", "#d3c5ae", "#efe6d7"),
  FLOOR_MEETING_WARM: floorCarpet("#dce3ec", "#d2dbe6", "#e6ecf3"),
  FLOOR_FOCUS: floorCarpet("#d8e3dd", "#cddad3", "#e3ece7"),
  DIVIDER_BLUE: lowDividerH("#2f6fed"),
  DIVIDER_SAGE: lowDividerH("#4ba86d"),
  DIVIDER_RUST: lowDividerH("#c66527"),
  DIVIDER_GOLD: lowDividerH("#d99a32"),
  WELCOME_MAT: welcomeMat(),
  SHADOW_WALL: softShadowBottom(),
  WALL_SOLID: wallSolid(),
  WALL_CAP: wallCap(),
  WALL_WINDOW: windowWall(),
  WALL_WHITEBOARD_L: whiteboardWall(true),

  // Row 1: Whiteboard R, Glass walls, Doors, Wall Art, Shelves, Plants
  WALL_WHITEBOARD_R: whiteboardWall(false),
  GLASS_H: glassWallH(),
  GLASS_V: glassWallV(),
  DOOR_CLOSED_L: doorTile(false, true),
  DOOR_CLOSED_R: doorTile(false, false),
  DOOR_OPEN_L: doorTile(true, true),
  DOOR_OPEN_R: doorTile(true, false),
  WALL_ART_A: (() => {
    const s = wallSolid();
    s.overlay(kenneyTile(16, 12));
    return s;
  })(),
  WALL_ART_B: (() => {
    const s = wallSolid();
    s.overlay(kenneyTile(17, 12));
    return s;
  })(),
  WALL_MAP_L: (() => {
    const s = wallSolid();
    s.overlay(kenneyTile(20, 12));
    return s;
  })(),
  WALL_MAP_R: (() => {
    const s = wallSolid();
    s.overlay(kenneyTile(21, 12));
    return s;
  })(),
  SHELF_L: bookshelfTile(),
  SHELF_M: kenneyTile(20, 17),
  SHELF_R: kenneyTile(21, 17),
  PLANT_A: kenneyTile(16, 0),
  PLANT_B: kenneyTile(17, 0),

  // Row 2: Desks (Kenney base + custom office tech) + Reception + Office chairs
  DESK_L_MON: makeDeskWith(0, 0, monitorOverlay()),
  DESK_M_LAPTOP: makeDeskWith(1, 0, laptopAndMugOverlay()),
  DESK_R_NOTE: makeDeskWith(2, 0, notebookAndLampOverlay()),
  DESK_PLAIN_L: receptionDeskTile("l"),
  DESK_PLAIN_M: receptionDeskTile("m"),
  DESK_PLAIN_R: receptionDeskTile("r"),
  DESK_FRONT_L: kenneyTile(0, 1),
  DESK_FRONT_M: kenneyTile(1, 1),
  DESK_FRONT_R: kenneyTile(2, 1),
  CHAIR_MOD_D: officeSwivelChair("d"),
  CHAIR_MOD_U: officeSwivelChair("u"),
  CHAIR_MOD_R: officeSwivelChair("r"),
  CHAIR_MOD_L: officeSwivelChair("l"),
  CHAIR_WOOD_D: kenneyTile(0, 3),
  CHAIR_WOOD_U: kenneyTile(1, 3),
  CHAIR_WOOD_R: kenneyTile(2, 3),
  CHAIR_WOOD_L: kenneyTile(3, 3),
  // Row 3: Meeting table (seamless continuous 3×2 conference table in Kenney oak palette)
  MEET_TL: meetingTableTile(0, 0),
  MEET_TM: meetingTableTile(0, 1),
  MEET_TR: meetingTableTile(0, 2),
  MEET_BL: meetingTableTile(1, 0),
  MEET_BM: meetingTableTile(1, 1),
  MEET_BR: meetingTableTile(1, 2),
  ROUND_TABLE: kenneyTile(7, 0),
  SOFA_RUST_L: sofaH("#c66527", "#dc8145", "#9f4d1a", "l"),
  SOFA_RUST_M: sofaH("#c66527", "#dc8145", "#9f4d1a", "m"),
  SOFA_RUST_R: sofaH("#c66527", "#dc8145", "#9f4d1a", "r"),
  SOFA_GREEN_L: sofaH("#4ba86d", "#6ec28b", "#378553", "l"),
  SOFA_GREEN_M: sofaH("#4ba86d", "#6ec28b", "#378553", "m"),
  SOFA_GREEN_R: sofaH("#4ba86d", "#6ec28b", "#378553", "r"),
  COUNTER_L: kenneyTile(0, 12),
  COUNTER_M: kenneyTile(1, 12),
  COUNTER_COFFEE: coffeeMachineOnCounter(),

  // Row 4: Counter sink, bottles, rugs (flat woven Kenney-palette rugs) & floor lamp
  COUNTER_SINK: kenneyTile(8, 12),
  COUNTER_PLATES: kenneyTile(7, 12),
  COUNTER_BOTTLES: kenneyTile(5, 12),
  COUNTER_FRONT_L: kenneyTile(0, 13),
  COUNTER_FRONT_M: kenneyTile(1, 13),
  COUNTER_FRONT_R: kenneyTile(2, 13),
  RUG_RUST_L: flatRug("#d49b76", "#b27652", "#e4b89a", "tl"),
  RUG_RUST_M: flatRug("#d49b76", "#b27652", "#e4b89a", "t"),
  RUG_RUST_R: flatRug("#d49b76", "#b27652", "#e4b89a", "tr"),
  RUG_RUST_ML: flatRug("#d49b76", "#b27652", "#e4b89a", "l"),
  RUG_RUST_MM: flatRug("#d49b76", "#b27652", "#e4b89a", ""),
  RUG_RUST_MR: flatRug("#d49b76", "#b27652", "#e4b89a", "r"),
  RUG_RUST_BL: flatRug("#d49b76", "#b27652", "#e4b89a", "bl"),
  RUG_RUST_BM: flatRug("#d49b76", "#b27652", "#e4b89a", "b"),
  RUG_RUST_BR: flatRug("#d49b76", "#b27652", "#e4b89a", "br"),
  RUG_GREEN_L: flatRug("#8bb59e", "#639079", "#a9cbb8", "tl"),
  RUG_GREEN_M: flatRug("#8bb59e", "#639079", "#a9cbb8", "t"),
  RUG_GREEN_R: flatRug("#8bb59e", "#639079", "#a9cbb8", "tr"),
  RUG_GREEN_ML: flatRug("#8bb59e", "#639079", "#a9cbb8", "l"),
  RUG_GREEN_MM: flatRug("#8bb59e", "#639079", "#a9cbb8", ""),
  RUG_GREEN_MR: flatRug("#8bb59e", "#639079", "#a9cbb8", "r"),
  RUG_GREEN_BL: flatRug("#8bb59e", "#639079", "#a9cbb8", "bl"),
  RUG_GREEN_BM: flatRug("#8bb59e", "#639079", "#a9cbb8", "b"),
  RUG_GREEN_BR: flatRug("#8bb59e", "#639079", "#a9cbb8", "br"),
  RUG_BLUE_L: flatRug("#8da8c8", "#6784a7", "#adc3dc", "tl"),
  RUG_BLUE_M: flatRug("#8da8c8", "#6784a7", "#adc3dc", "t"),
  RUG_BLUE_R: flatRug("#8da8c8", "#6784a7", "#adc3dc", "tr"),
  RUG_BLUE_ML: flatRug("#8da8c8", "#6784a7", "#adc3dc", "l"),
  RUG_BLUE_MM: flatRug("#8da8c8", "#6784a7", "#adc3dc", ""),
  RUG_BLUE_MR: flatRug("#8da8c8", "#6784a7", "#adc3dc", "r"),
  RUG_BLUE_BL: flatRug("#8da8c8", "#6784a7", "#adc3dc", "bl"),
  RUG_BLUE_BM: flatRug("#8da8c8", "#6784a7", "#adc3dc", "b"),
  RUG_BLUE_BR: flatRug("#8da8c8", "#6784a7", "#adc3dc", "br"),
  RUG_GOLD_L: flatRug("#d8c28c", "#b59d65", "#e7d7ad", "tl"),
  RUG_GOLD_M: flatRug("#d8c28c", "#b59d65", "#e7d7ad", "t"),
  RUG_GOLD_R: flatRug("#d8c28c", "#b59d65", "#e7d7ad", "tr"),
  RUG_GOLD_ML: flatRug("#d8c28c", "#b59d65", "#e7d7ad", "l"),
  RUG_GOLD_MM: flatRug("#d8c28c", "#b59d65", "#e7d7ad", ""),
  RUG_GOLD_MR: flatRug("#d8c28c", "#b59d65", "#e7d7ad", "r"),
  RUG_GOLD_BL: flatRug("#d8c28c", "#b59d65", "#e7d7ad", "bl"),
  RUG_GOLD_BM: flatRug("#d8c28c", "#b59d65", "#e7d7ad", "b"),
  RUG_GOLD_BR: flatRug("#d8c28c", "#b59d65", "#e7d7ad", "br"),
  LAMP_STAND: floorLamp(),
  // Row 5: Team-specific workstations & props (v3)
  DESK_DUAL_MON: makeDeskWith(0, 0, dualMonitorOverlay()),
  DESK_TABLET: makeDeskWith(1, 0, designTabletOverlay()),
  PROP_SERVER_RACK: serverRackTile(),
  PROP_EASEL: designEaselTile(),
  PROP_KANBAN: kanbanBoardTile(),
  PROP_WATER_COOLER: waterCoolerTile(),
};

const tileNames = Object.keys(TILES);
const ATLAS_COLS = 16;
const ATLAS_ROWS = Math.ceil(tileNames.length / ATLAS_COLS);
const TILE_PX = 32; // integer 2× scale of 16×16
const atlasBuf = Buffer.alloc(ATLAS_COLS * TILE_PX * ATLAS_ROWS * TILE_PX * 4);
const tileIndex = {};
tileNames.forEach((name, idx) => {
  const tx = idx % ATLAS_COLS;
  const ty = Math.floor(idx / ATLAS_COLS);
  TILES[name].blitInto(atlasBuf, ATLAS_COLS * TILE_PX, tx, ty, 2);
  tileIndex[name] = idx;
});

// ---------- 14 Avatars (32×32 cells, 4 dirs × 16 frames including talk and six emotes) ----------
const AVATARS = [
  { shirt: "#c66527", pants: "#494949", hair: "#3b2618", skin: "#f0c8a0" },
  { shirt: "#2f6fed", pants: "#3f4654", hair: "#5a3418", skin: "#dfa578" },
  { shirt: "#4ba86d", pants: "#414852", hair: "#1e1c1a", skin: "#b37349" },
  { shirt: "#d99b29", pants: "#494949", hair: "#a8742a", skin: "#f5d7bc" },
  { shirt: "#7b5cc4", pants: "#363b47", hair: "#2b1d16", skin: "#8d5a3b" },
  { shirt: "#d15b84", pants: "#45414f", hair: "#4a2545", skin: "#f0c8a0" },
  { shirt: "#2a9d8f", pants: "#3d4652", hair: "#7e7e7e", skin: "#dfa578" },
  { shirt: "#5e7488", pants: "#393e46", hair: "#3a2412", skin: "#c98f65" },
  { shirt: "#e07a5f", pants: "#3d405b", hair: "#1f1b18", skin: "#f4d2b4" },
  { shirt: "#3d405b", pants: "#525252", hair: "#c29248", skin: "#e6b68c" },
  { shirt: "#52796f", pants: "#354f52", hair: "#2c1b12", skin: "#9e6340" },
  { shirt: "#b56576", pants: "#3a3442", hair: "#6d3b22", skin: "#f0c8a0" },
  { shirt: "#3a86ff", pants: "#333945", hair: "#222222", skin: "#d89f72" },
  { shirt: "#8ac926", pants: "#404642", hair: "#5c3c24", skin: "#865233" },
];
const DIRS = ["down", "left", "right", "up"];
const FRAMES = 16;

function drawAvatar(a, dir, frame, avatarIndex) {
  const s = new Sprite16();
  const shirt = hex(a.shirt);
  const shirtHi = [
    Math.min(255, shirt[0] + 24),
    Math.min(255, shirt[1] + 24),
    Math.min(255, shirt[2] + 24),
    255,
  ];
  const pants = hex(a.pants);
  const hair = hex(a.hair);
  const skin = hex(a.skin);
  const outline = hex("#36291f");
  const eye = hex("#261c16");
  const accent = hex(
    [
      "#f0bc55",
      "#87c9ee",
      "#a9d783",
      "#e7ae58",
      "#d9b2ff",
      "#f2a7c1",
      "#85d8cc",
      "#b7c8dc",
      "#ffb18f",
      "#e4ca89",
      "#a3c7b3",
      "#f2b2bb",
      "#a9c7ff",
      "#cae47f",
    ][avatarIndex],
  );
  const hairStyle = [
    "short",
    "side",
    "curl",
    "bun",
    "long",
    "fringe",
    "short",
    "cap",
    "curl",
    "bob",
    "long",
    "bun",
    "side",
    "cap",
  ][avatarIndex];
  const talking = frame === 4 || frame === 5;
  const wave = frame === 6 || frame === 7;
  const clap = frame === 8 || frame === 9;
  const thumbsUp = frame === 10;
  const heart = frame === 11;
  const raiseHand = frame === 12;
  const dance = frame === 13 || frame === 14;
  const cheer = frame === 15;
  const walking = frame === 2 || frame === 3;
  const breathe = frame === 1 || frame === 5;
  const sideFacing = dir === "left" || dir === "right";

  // Small contact shadow keeps every pose grounded on the office floor.
  s.rect(4, 14, 8, 2, hex("#3a2d1f", 72));
  const legL =
    walking && frame === 2
      ? -1
      : walking && frame === 3
        ? 1
        : dance && frame === 13
          ? -1
          : dance && frame === 14
            ? 1
            : 0;
  const legR = -legL;
  const legLX = sideFacing ? 6 : 5 + (legL < 0 ? 0 : legL);
  const legRX = sideFacing ? 8 : 9 + (legR < 0 ? 0 : legR);
  const legLHeight = 3 - Math.max(0, legL);
  const legRHeight = 3 - Math.max(0, legR);
  const legLSoleY = 12 + legLHeight - 1;
  const legRSoleY = 12 + legRHeight - 1;
  s.rect(legLX, 12, 2, legLHeight, pants);
  s.rect(legRX, 12, 2, legRHeight, pants);
  s.hline(legLX, legLSoleY, 2, outline);
  s.hline(legRX, legRSoleY, 2, outline);
  s.set(legLX, legLSoleY, hex("#6f5848"));
  s.set(legRX, legRSoleY, hex("#6f5848"));

  const bob = breathe ? 1 : 0;
  const ty = 7 + bob;
  if (sideFacing) {
    s.rect(5, ty, 6, 5, outline);
    s.rect(6, ty + 1, 4, 4, shirt);
    s.hline(6, ty + 1, 4, shirtHi);
    s.set(dir === "left" ? 9 : 6, ty + 3, accent);
  } else {
    s.rect(4, ty, 8, 5, outline);
    s.rect(5, ty + 1, 6, 4, shirt);
    s.hline(5, ty + 1, 6, shirtHi);
    // Collar, lanyard and a small pocket add identity without changing the silhouette.
    s.set(7, ty + 1, hex("#f7e5c3"));
    s.set(8, ty + 1, hex("#f7e5c3"));
    s.vline(8, ty + 2, 2, accent);
    s.rect(9, ty + 3, 2, 1, accent);
  }

  const swing = walking ? (frame === 2 ? 1 : -1) : dance ? (frame === 13 ? -1 : 1) : 0;
  if (sideFacing) {
    const armX = dir === "left" ? 3 : 11;
    const handX = dir === "left" ? 2 : 13;
    s.rect(armX, ty + 1 + swing, 2, 3, shirt);
    s.set(handX, ty + 4 + swing, skin);
  } else {
    s.rect(3, ty + 1 + swing, 1, 3, shirt);
    s.set(3, ty + 4 + swing, skin);
    s.rect(12, ty + 1 - swing, 1, 3, shirt);
    s.set(12, ty + 4 - swing, skin);
  }

  // Head and hair.
  const hy = 2 + bob;
  if (sideFacing) {
    s.rect(5, hy, 6, 6, outline);
    s.rect(6, hy + 1, 4, 4, skin);
  } else {
    s.rect(4, hy, 8, 6, outline);
    s.rect(5, hy + 1, 6, 4, skin);
  }
  if (dir === "up") {
    s.rect(4, hy, 8, 5, hair);
    s.hline(5, hy + 4, 6, hex("#513a2b"));
  } else {
    if (sideFacing) {
      const backX = dir === "left" ? 10 : 5;
      s.rect(5, hy, 6, 2, hair);
      if (hairStyle === "cap") {
        s.rect(5, hy, 6, 2, hex("#4b5264"));
        s.rect(dir === "left" ? 6 : 9, hy + 1, 2, 1, accent);
      } else if (hairStyle === "curl") {
        s.set(6, hy - 1, hair);
        s.set(9, hy - 1, hair);
        s.set(backX, hy + 2, hair);
      } else if (hairStyle === "bun") {
        s.rect(backX, hy - 1, 2, 2, hair);
      } else if (hairStyle === "long" || hairStyle === "bob") {
        s.rect(backX, hy + 1, 2, hairStyle === "bob" ? 3 : 4, hair);
      } else if (hairStyle === "side" || hairStyle === "fringe") {
        s.rect(backX, hy + 1, 2, 3, hair);
      } else {
        s.set(backX, hy + 2, hair);
      }
    } else {
      s.rect(4, hy, 8, 2, hair);
      if (hairStyle === "curl") {
        for (const x of [4, 7, 10, 12]) s.set(x, hy + 2, hair);
        s.set(5, hy - 1, hair);
        s.set(10, hy - 1, hair);
      } else if (hairStyle === "cap") {
        s.rect(4, hy, 8, 2, hex("#4b5264"));
        s.rect(9, hy + 1, 5, 1, accent);
      } else if (hairStyle === "bun") {
        s.rect(10, hy - 1, 3, 2, hair);
        s.set(12, hy + 1, hair);
      } else if (hairStyle === "side" || hairStyle === "fringe") {
        s.rect(dir === "right" ? 4 : 9, hy + 1, 3, 3, hair);
      } else if (hairStyle === "long" || hairStyle === "bob") {
        s.rect(4, hy + 1, 2, 4, hair);
        s.rect(10, hy + 1, 2, hairStyle === "bob" ? 3 : 4, hair);
      } else {
        s.set(4, hy + 2, hair);
        s.set(11, hy + 2, hair);
      }
    }
    if (dir === "down") {
      s.set(6, hy + 3, eye);
      s.set(9, hy + 3, eye);
      s.set(7, hy + 5, talking && frame === 5 ? hex("#6f2d25") : hex("#8b5140"));
      if (talking && frame === 5) s.set(7, hy + 5, hex("#f5d3b7"));
      if (avatarIndex % 5 === 1 || avatarIndex === 8) {
        s.hline(5, hy + 3, 2, hex("#57423b"));
        s.hline(9, hy + 3, 2, hex("#57423b"));
        s.set(5, hy + 4, hex("#57423b"));
        s.set(10, hy + 4, hex("#57423b"));
      }
    } else if (sideFacing) {
      const featureX = dir === "left" ? 6 : 9;
      const noseX = dir === "left" ? 5 : 10;
      s.set(featureX, hy + 3, eye);
      s.set(noseX, hy + 4, skin);
      s.set(featureX, hy + 5, talking && frame === 5 ? hex("#f5d3b7") : hex("#8b5140"));
    }
  }

  // Gesture silhouettes are clear even at the game's native 32px sprite size.
  if (wave) {
    s.rect(2, 7, 2, 3, outline);
    s.set(2, 6, skin);
    s.set(3, 5 + (frame === 7 ? 0 : 1), skin);
    s.set(1, 5 + (frame === 7 ? 1 : 2), skin);
    s.set(3, 4 + (frame === 7 ? 0 : 1), skin);
  } else if (raiseHand || cheer) {
    s.rect(2, 5, 2, 5, shirt);
    s.set(2, 4, skin);
    s.set(1, 3, skin);
    if (cheer) {
      s.rect(12, 5, 2, 5, shirt);
      s.set(13, 4, skin);
      s.set(14, 3, skin);
    }
  } else if (thumbsUp) {
    s.rect(12, 7, 2, 3, shirt);
    s.rect(13, 5, 2, 3, skin);
    s.set(14, 4, skin);
  } else if (clap) {
    s.rect(3, 9, 3, 2, shirt);
    s.rect(10, 9, 3, 2, shirt);
    s.set(frame === 8 ? 7 : 8, 10, skin);
    s.set(frame === 8 ? 8 : 7, 10, skin);
  } else if (heart) {
    s.rect(3, 6, 2, 3, shirt);
    s.rect(11, 6, 2, 3, shirt);
    s.set(6, 7, skin);
    s.set(9, 7, skin);
    s.set(7, 8, hex("#d55c76"));
    s.set(8, 8, hex("#d55c76"));
    s.set(7, 9, hex("#d55c76"));
  } else if (dance) {
    s.rect(2, frame === 13 ? 7 : 5, 2, 3, shirt);
    s.set(2, frame === 13 ? 6 : 4, skin);
    s.rect(12, frame === 13 ? 5 : 7, 2, 3, shirt);
    s.set(13, frame === 13 ? 4 : 6, skin);
  }
  return s;
}

const avW = FRAMES * TILE_PX;
const avH = AVATARS.length * DIRS.length * TILE_PX;
const avBuf = Buffer.alloc(avW * avH * 4);
AVATARS.forEach((a, ai) => {
  DIRS.forEach((dir, di) => {
    for (let f = 0; f < FRAMES; f++) {
      drawAvatar(a, dir, f, ai).blitInto(avBuf, avW, f, ai * DIRS.length + di, 2);
    }
  });
});

// ---------- 4 Animated Office Pets (16×16 → integer 2× = 32×32) ----------
// Rows: 0=cat (Mochi), 1=dog (Biscuit), 2=bird (Pip), 3=bunny (Clover)
// Cols: 0=idle0, 1=idle1, 2=walkR0, 3=walkR1, 4=walkL0, 5=walkL1, 6=sleep, 7=happy
const PET_SPECIES = ["cat", "dog", "bird", "bunny"];
const PET_FRAMES = 8;

function flipH(sprite) {
  const out = new Sprite16();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      const d = (y * 16 + (15 - x)) * 4;
      out.px[d] = sprite.px[i];
      out.px[d + 1] = sprite.px[i + 1];
      out.px[d + 2] = sprite.px[i + 2];
      out.px[d + 3] = sprite.px[i + 3];
    }
  }
  return out;
}

function drawPet(species, frame) {
  if (frame === 4) return flipH(drawPet(species, 2));
  if (frame === 5) return flipH(drawPet(species, 3));

  const s = new Sprite16();
  const shadow = hex("#3a2d1f", 72);
  const eye = hex("#1e1815");
  const pink = hex("#f48fb1");
  const white = hex("#fff8ee");

  const isIdle1 = frame === 1;
  const isWalk = frame === 2 || frame === 3;
  const step = frame === 3 ? 1 : 0;
  const isSleep = frame === 6;
  const isHappy = frame === 7;
  const hopY = isHappy ? -2 : 0;

  if (species === "cat") {
    const fur = hex("#e58a2e");
    const furHi = hex("#f5aa4c");
    const stripe = hex("#b05a19");
    const cream = hex("#fae2c0");

    s.rect(3, 13, 10, 2, shadow);
    if (isSleep) {
      // Curled ginger tabby loaf
      s.rect(3, 9, 10, 5, fur);
      s.rect(4, 10, 8, 3, furHi);
      s.rect(5, 9, 2, 2, stripe);
      s.rect(8, 9, 2, 2, stripe);
      // Tucked head
      s.rect(9, 8, 4, 4, fur);
      s.set(9, 7, stripe);
      s.set(12, 7, stripe);
      s.rect(10, 10, 2, 1, eye); // closed eyes
      // Curled tail around front
      s.rect(3, 12, 4, 2, stripe);
      return s;
    }

    if (isWalk) {
      // Side-profile walking right
      s.rect(3, 8, 8, 4, fur);
      s.rect(4, 8, 6, 2, furHi);
      s.set(5, 8, stripe);
      s.set(7, 8, stripe);
      // Legs alternating
      s.rect(4 + step, 12, 2, 2, fur);
      s.rect(8 - step, 12, 2, 2, cream);
      // Head facing right
      s.rect(9, 5, 5, 5, fur);
      s.rect(10, 6, 3, 3, furHi);
      s.rect(9, 3, 2, 2, stripe);
      s.rect(12, 3, 2, 2, stripe);
      s.set(10, 4, pink);
      s.set(12, 7, eye);
      s.set(13, 8, pink);
      // Swishing tail behind
      s.rect(1, 6 + step, 2, 3, stripe);
      s.set(2, 5 + step, furHi);
      return s;
    }

    // Front sitting (idle0, idle1, happy)
    const y = hopY;
    s.rect(4, 8 + y, 8, 5, fur);
    s.rect(5, 9 + y, 6, 4, furHi);
    s.rect(6, 10 + y, 4, 3, cream);
    s.rect(5, 13 + y, 2, 1, cream);
    s.rect(9, 13 + y, 2, 1, cream);
    // Head
    s.rect(4, 4 + y, 8, 5, fur);
    s.rect(5, 5 + y, 6, 3, furHi);
    s.set(7, 4 + y, stripe);
    s.set(8, 4 + y, stripe);
    // Ears
    s.rect(4, 2 + y, 2, 2, stripe);
    s.rect(10, 2 + y, 2, 2, stripe);
    s.set(5, 3 + y, pink);
    s.set(10, 3 + y, pink);
    // Eyes
    if (isHappy) {
      s.rect(5, 6 + y, 2, 1, eye);
      s.rect(9, 6 + y, 2, 1, eye);
    } else if (isIdle1) {
      s.rect(6, 7 + y, 1, 1, eye);
      s.rect(9, 7 + y, 1, 1, eye);
    } else {
      s.set(6, 6 + y, eye);
      s.set(9, 6 + y, eye);
    }
    s.set(7, 7 + y, pink);
    s.set(8, 7 + y, pink);
    // Tail swishing
    const tx = isIdle1 || isHappy ? 13 : 12;
    s.rect(12, 10 + y, 2, 3, stripe);
    s.rect(tx, 7 + y, 2, 3, fur);
    return s;
  }

  if (species === "dog") {
    // Biscuit — golden corgi pup
    const coat = hex("#d88b3a");
    const coatHi = hex("#eeb05c");
    const dark = hex("#8f531d");
    const collar = hex("#d94646");

    s.rect(3, 13, 10, 2, shadow);
    if (isSleep) {
      s.rect(3, 9, 10, 5, coat);
      s.rect(4, 10, 7, 3, coatHi);
      s.rect(9, 8, 4, 4, coat);
      s.rect(10, 10, 3, 2, white);
      s.rect(10, 9, 2, 1, eye);
      s.rect(9, 7, 2, 2, dark);
      return s;
    }

    if (isWalk) {
      s.rect(3, 8, 8, 4, coat);
      s.rect(4, 8, 6, 2, coatHi);
      s.rect(9, 10, 2, 2, white); // chest
      s.rect(9, 9, 2, 1, collar);
      // Short corgi legs
      s.rect(4 + step, 12, 2, 2, white);
      s.rect(8 - step, 12, 2, 2, white);
      // Head
      s.rect(9, 5, 5, 5, coat);
      s.rect(11, 7, 3, 3, white);
      s.rect(9, 3, 2, 3, dark); // perky ear
      s.rect(11, 3, 2, 2, coatHi);
      s.set(11, 6, eye);
      s.set(13, 8, eye); // nose
      // Little wagging nub tail
      s.rect(2, 7 + step, 2, 2, white);
      return s;
    }

    const y = hopY;
    s.rect(4, 8 + y, 8, 5, coat);
    s.rect(5, 9 + y, 6, 4, white); // fluffy white chest
    s.rect(5, 8 + y, 6, 1, collar);
    s.rect(5, 13 + y, 2, 1, white);
    s.rect(9, 13 + y, 2, 1, white);
    // Head
    s.rect(4, 4 + y, 8, 5, coat);
    s.rect(5, 5 + y, 6, 3, coatHi);
    s.rect(6, 6 + y, 4, 3, white); // muzzle
    // Big corgi ears
    s.rect(3, 2 + y, 3, 3, dark);
    s.rect(10, 2 + y, 3, 3, dark);
    s.set(4, 3 + y, pink);
    s.set(11, 3 + y, pink);
    // Eyes + nose + happy tongue
    s.set(6, 6 + y, eye);
    s.set(9, 6 + y, eye);
    s.rect(7, 7 + y, 2, 1, eye);
    if (isHappy || isIdle1) {
      s.rect(7, 8 + y, 2, 1, pink);
    }
    return s;
  }

  if (species === "bird") {
    // Pip — plump emerald & sunny-yellow budgie
    const green = hex("#2fa866");
    const greenDk = hex("#1f7848");
    const yellow = hex("#f6d55c");
    const beak = hex("#e58a2e");

    s.rect(5, 13, 6, 2, shadow);
    if (isSleep) {
      // Fluffed sleeping ball
      s.rect(4, 8, 8, 5, green);
      s.rect(5, 7, 6, 3, yellow);
      s.rect(5, 10, 6, 2, greenDk);
      s.rect(7, 9, 2, 1, eye);
      s.rect(6, 13, 1, 1, beak);
      s.rect(9, 13, 1, 1, beak);
      return s;
    }

    if (isWalk) {
      const hop = step === 0 ? 0 : -1;
      s.rect(5, 7 + hop, 6, 5, green);
      s.rect(6, 8 + hop, 4, 3, greenDk); // wing
      s.rect(7, 4 + hop, 5, 4, yellow);
      s.set(10, 5 + hop, eye);
      s.rect(12, 6 + hop, 2, 1, beak);
      // Tail feathers
      s.rect(2, 10 + hop, 3, 2, greenDk);
      // Feet
      s.rect(6 + step, 12, 1, 2, beak);
      s.rect(9 - step, 12, 1, 2, beak);
      return s;
    }

    const y = hopY;
    s.rect(5, 7 + y, 6, 5, green);
    s.rect(4, 8 + y, 1, 3, greenDk);
    s.rect(11, 8 + y, 1, 3, greenDk);
    if (isHappy) {
      // Fluttering wings out!
      s.rect(2, 6 + y, 3, 2, green);
      s.rect(11, 6 + y, 3, 2, green);
    }
    // Yellow head
    s.rect(5, 4 + y, 6, 4, yellow);
    if (isIdle1) {
      s.set(6, 5 + y, eye);
      s.set(9, 6 + y, eye);
    } else {
      s.set(6, 5 + y, eye);
      s.set(9, 5 + y, eye);
    }
    s.rect(7, 6 + y, 2, 1, beak);
    // Feet
    s.rect(6, 12 + y, 1, 2, beak);
    s.rect(9, 12 + y, 1, 2, beak);
    return s;
  }

  // Clover — cream & cocoa lop-eared bunny
  const body = hex("#f4ede1");
  const shade = hex("#d9ccb8");
  const cocoa = hex("#8a6246");

  s.rect(4, 13, 8, 2, shadow);
  if (isSleep) {
    s.rect(4, 9, 8, 5, body);
    s.rect(5, 10, 6, 3, shade);
    s.rect(3, 11, 2, 2, white); // cotton tail
    s.rect(9, 8, 3, 4, cocoa); // floppy ear
    s.rect(10, 10, 2, 1, eye);
    return s;
  }

  if (isWalk) {
    const hop = step === 0 ? 0 : -2;
    s.rect(4, 8 + hop, 7, 4, body);
    s.rect(5, 9 + hop, 5, 2, shade);
    s.rect(2, 9 + hop, 2, 2, white); // cotton tail
    s.rect(9, 5 + hop, 4, 4, body);
    s.rect(8, 2 + hop, 2, 4, cocoa); // tall ear
    s.set(11, 6 + hop, eye);
    s.set(12, 7 + hop, pink);
    s.rect(5 + step, 12 + hop, 2, 2, shade);
    s.rect(9 - step, 12 + hop, 2, 2, body);
    return s;
  }

  const y = hopY;
  s.rect(5, 8 + y, 6, 5, body);
  s.rect(6, 9 + y, 4, 3, white);
  s.rect(5, 13 + y, 2, 1, shade);
  s.rect(9, 13 + y, 2, 1, shade);
  // Head
  s.rect(5, 4 + y, 6, 5, body);
  // Long ears (one twitches on idle1, both perk on happy)
  s.rect(5, 1 + y, 2, 4, cocoa);
  s.rect(9, (isIdle1 ? 2 : 1) + y, 2, 4, cocoa);
  s.set(6, 2 + y, pink);
  s.set(9, (isIdle1 ? 3 : 2) + y, pink);
  s.set(6, 6 + y, eye);
  s.set(9, 6 + y, eye);
  s.rect(7, 7 + y, 2, 1, pink);
  return s;
}

const petW = PET_FRAMES * TILE_PX;
const petH = PET_SPECIES.length * TILE_PX;
const petBuf = Buffer.alloc(petW * petH * 4);
PET_SPECIES.forEach((species, row) => {
  for (let f = 0; f < PET_FRAMES; f++) {
    drawPet(species, f).blitInto(petBuf, petW, f, row, 2);
  }
});

// ---------- 4 Interactive Props (16×16 → integer 2× = 32×32) ----------
// Cols: 0=tv, 1=speaker, 2=arcade, 3=gong
const PROP_KINDS = ["tv", "speaker", "arcade", "gong"];

function drawProp(kind) {
  const s = new Sprite16();
  const shadow = hex("#3a2d1f", 72);

  if (kind === "tv") {
    const bezel = hex("#262930");
    const frameHi = hex("#3d424d");
    const screen = hex("#254e70");
    const screenHi = hex("#4fa3d1");
    const led = hex("#34d399");
    s.rect(3, 14, 10, 2, shadow);
    s.rect(1, 2, 14, 10, bezel);
    s.rect(1, 2, 14, 1, frameHi);
    s.rect(2, 3, 12, 8, screen);
    // Subtle screen highlight + UI card bars
    s.rect(3, 4, 5, 3, screenHi);
    s.rect(9, 4, 4, 2, hex("#67c3f0"));
    s.rect(3, 8, 10, 2, hex("#1d3b56"));
    s.set(13, 11, led);
    // Stand
    s.rect(6, 12, 4, 2, bezel);
    s.rect(4, 13, 8, 1, frameHi);
    return s;
  }

  if (kind === "speaker") {
    const wood = hex("#7a5436");
    const woodHi = hex("#9a6d48");
    const grill = hex("#2d3138");
    const cone = hex("#4b525e");
    const coneCenter = hex("#1d2026");
    const led = hex("#10b981");
    s.rect(3, 14, 10, 2, shadow);
    s.rect(3, 2, 10, 12, wood);
    s.rect(3, 2, 10, 1, woodHi);
    s.rect(4, 3, 8, 10, grill);
    // Tweeter
    s.rect(6, 4, 4, 3, cone);
    s.rect(7, 5, 2, 1, coneCenter);
    // Woofer
    s.rect(5, 8, 6, 4, cone);
    s.rect(7, 9, 2, 2, coneCenter);
    // Power LED
    s.set(11, 3, led);
    return s;
  }

  if (kind === "arcade") {
    const cab = hex("#342c66");
    const cabHi = hex("#4c418f");
    const trim = hex("#ec4899");
    const crt = hex("#164e63");
    const crtHi = hex("#22d3ee");
    const deck = hex("#1e1b38");
    s.rect(2, 14, 12, 2, shadow);
    s.rect(2, 1, 12, 14, cab);
    s.rect(2, 1, 12, 1, cabHi);
    // Lit marquee
    s.rect(3, 2, 10, 2, trim);
    s.rect(5, 2, 6, 1, hex("#fde047"));
    // CRT screen
    s.rect(3, 5, 10, 5, crt);
    s.rect(4, 6, 8, 3, crtHi);
    s.set(6, 7, hex("#f43f5e"));
    s.set(9, 7, hex("#fde047"));
    // Control deck + joystick + buttons
    s.rect(2, 10, 12, 2, deck);
    s.set(4, 9, hex("#ef4444"));
    s.set(4, 10, hex("#e5e7eb"));
    s.set(9, 10, hex("#facc15"));
    s.set(11, 10, hex("#22c55e"));
    // Coin door
    s.rect(6, 12, 4, 2, hex("#231f42"));
    s.set(7, 13, hex("#f97316"));
    return s;
  }

  // Celebration Gong
  const frame = hex("#6b3f21");
  const frameHi = hex("#8f5932");
  const brassDk = hex("#b45309");
  const brass = hex("#f59e0b");
  const brassHi = hex("#fde68a");
  const cord = hex("#dc2626");
  s.rect(2, 14, 12, 2, shadow);
  // Top crossbar & pillars
  s.rect(1, 2, 14, 2, frame);
  s.rect(1, 2, 14, 1, frameHi);
  s.rect(2, 4, 2, 11, frame);
  s.rect(12, 4, 2, 11, frame);
  // Red cords
  s.set(5, 4, cord);
  s.set(10, 4, cord);
  // Brass gong disc
  s.rect(5, 5, 6, 8, brassDk);
  s.rect(4, 6, 8, 6, brassDk);
  s.rect(5, 6, 6, 6, brass);
  s.rect(6, 7, 4, 4, brassHi);
  s.rect(7, 8, 2, 2, brass);
  return s;
}

const propW = PROP_KINDS.length * TILE_PX;
const propH = TILE_PX;
const propBuf = Buffer.alloc(propW * propH * 4);
PROP_KINDS.forEach((kind, col) => {
  drawProp(kind).blitInto(propBuf, propW, col, 0, 2);
});

const REFINED_PETS_PATH = resolve(here, "../source/pets.png");
const REFINED_PROPS_PATH = resolve(here, "../source/props.png");

mkdirSync(OUT_DIR, { recursive: true });
const rebuildTiles = process.argv.includes("--rebuild-tiles");
const tileAtlasOut = resolve(OUT_DIR, "office-tiles.png");
if (rebuildTiles) {
  writeFileSync(tileAtlasOut, encodePng(ATLAS_COLS * TILE_PX, ATLAS_ROWS * TILE_PX, atlasBuf));
} else if (existsSync(REFINED_TILES_PATH)) {
  copyFileSync(REFINED_TILES_PATH, tileAtlasOut);
} else {
  throw new Error(
    `Refined tileset source missing at ${REFINED_TILES_PATH}; restore it or pass --rebuild-tiles for the procedural atlas.`,
  );
}
writeFileSync(resolve(OUT_DIR, "avatars.png"), encodePng(avW, avH, avBuf));
const petsOut = resolve(OUT_DIR, "pets.png");
if (!rebuildTiles && existsSync(REFINED_PETS_PATH)) {
  copyFileSync(REFINED_PETS_PATH, petsOut);
} else {
  writeFileSync(petsOut, encodePng(petW, petH, petBuf));
}
const propsOut = resolve(OUT_DIR, "props.png");
if (!rebuildTiles && existsSync(REFINED_PROPS_PATH)) {
  copyFileSync(REFINED_PROPS_PATH, propsOut);
} else {
  writeFileSync(propsOut, encodePng(propW, propH, propBuf));
}
writeFileSync(
  TILES_META_OUT,
  JSON.stringify(
    {
      tileSize: TILE_PX,
      cols: ATLAS_COLS,
      rows: ATLAS_ROWS,
      avatarCount: AVATARS.length,
      avatarFrames: FRAMES,
      avatarLayout: "avatar-major-direction-rows",
      avatarStates: {
        idle: [0, 1],
        walk: [2, 3],
        talk: [4, 5],
        wave: [6, 7],
        clap: [8, 9],
        thumbs_up: [10],
        heart: [11],
        raise_hand: [12],
        dance: [13, 14, 15],
      },
      petSpecies: PET_SPECIES,
      petFrames: PET_FRAMES,
      index: tileIndex,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  `Built ${tileNames.length} v2 tiles (${ATLAS_COLS}x${ATLAS_ROWS}), ${AVATARS.length} avatars (${FRAMES} frames × 4 dirs; ${avW}x${avH}), ${PET_SPECIES.length} pets (${petW}x${petH}), and ${PROP_KINDS.length} props (${propW}x${propH})`,
);
