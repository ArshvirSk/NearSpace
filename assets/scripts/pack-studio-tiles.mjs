// Packs the variable-rect 768×320 Office Tileset Studio sheet (`assets/source/office-tiles-studio.png`)
// into NearSpace's 512×256 (16×8 × 32×32) Tiled grid (`assets/source/office-tiles.png`).
// Run: node assets/scripts/pack-studio-tiles.mjs

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const STUDIO_PNG = resolve(here, "../source/office-tiles-studio.png");
const BASE_TILES_PNG = resolve(here, "../source/office-tiles.png");
const TILES_META = JSON.parse(readFileSync(resolve(here, "../maps/tiles.json"), "utf8"));
const IDX = TILES_META.index;

const T = 32;
const COLS = 16;
const ROWS = 8;

async function slice(left, top, width, height, outW = T, outH = T, fit = "fill") {
  return sharp(STUDIO_PNG)
    .extract({ left, top, width, height })
    .resize(outW, outH, {
      kernel: sharp.kernel.nearest,
      fit,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
}

async function sliceRow(left, top, width, height, count) {
  const strip = await sharp(STUDIO_PNG)
    .extract({ left, top, width, height })
    .resize(count * T, T, { kernel: sharp.kernel.nearest, fit: "fill" })
    .png()
    .toBuffer();
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push(
      await sharp(strip)
        .extract({ left: i * T, top: 0, width: T, height: T })
        .png()
        .toBuffer(),
    );
  }
  return out;
}

const composites = [];
const put = (name, buf) => {
  const idx = IDX[name];
  if (idx === undefined) throw new Error(`Unknown tile: ${name}`);
  composites.push({
    input: buf,
    left: (idx % COLS) * T,
    top: Math.floor(idx / COLS) * T,
  });
};

// 1. Floors
const floorWarm = await slice(0, 0, 64, 64);
put("FLOOR_WARM_A", floorWarm);
put("FLOOR_WARM_B", await sharp(floorWarm).flop().png().toBuffer());

const floorSlate = await slice(64, 0, 64, 64);
put("FLOOR_SLATE_A", floorSlate);
put("FLOOR_SLATE_B", await sharp(floorSlate).flop().png().toBuffer());

const floorStudio = await slice(128, 0, 64, 64);
put("FLOOR_STUDIO_A", floorStudio);
put("FLOOR_STUDIO_B", await sharp(floorStudio).flop().png().toBuffer());

put("FLOOR_CAFE", await slice(128, 0, 64, 64));
put("FLOOR_MEETING_WARM", await slice(192, 0, 64, 64));
put("FLOOR_FOCUS", await slice(256, 0, 64, 64));

// 2. Dividers (wall_shelf_accent 640,64,128,32 -> 4 colored 32×32 segments with muted matte top caps)
async function buildMutedDivider(left, capRgb) {
  const base = await slice(left, 64, 32, 32);
  const cap = await sharp({
    create: { width: 32, height: 5, channels: 4, background: { ...capRgb, alpha: 1 } },
  })
    .png()
    .toBuffer();
  return sharp(base)
    .composite([{ input: cap, left: 0, top: 0 }])
    .png()
    .toBuffer();
}
put("DIVIDER_BLUE", await buildMutedDivider(640, { r: 91, g: 112, b: 131 }));
put("DIVIDER_SAGE", await buildMutedDivider(672, { r: 100, g: 128, b: 109 }));
put("DIVIDER_RUST", await buildMutedDivider(704, { r: 158, g: 98, b: 72 }));
put("DIVIDER_GOLD", await buildMutedDivider(736, { r: 168, g: 138, b: 80 }));

// 3. Welcome mat & walls (all wall tiles sliced from the exact same studio wall band so trim & color match 100%)
put("WELCOME_MAT", await slice(0, 128, 64, 64));
put("WALL_SOLID", await slice(32, 64, 10, 64));
put("WALL_CAP", await slice(0, 64, 32, 64));
put("WALL_WINDOW", await slice(36, 64, 40, 64));
const [wbL, wbR] = await sliceRow(76, 64, 80, 64, 2);
put("WALL_WHITEBOARD_L", wbL);
put("WALL_WHITEBOARD_R", wbR);

put("GLASS_H", await slice(160, 64, 64, 64));
put("GLASS_V", await slice(224, 64, 32, 64));
const [dcL, dcR] = await sliceRow(256, 64, 96, 64, 2);
put("DOOR_CLOSED_L", dcL);
put("DOOR_CLOSED_R", dcR);
const [doL, doR] = await sliceRow(352, 64, 96, 64, 2);
put("DOOR_OPEN_L", doL);
put("DOOR_OPEN_R", doR);
const [artA, artB] = await sliceRow(448, 64, 96, 64, 2);
put("WALL_ART_A", artA);
put("WALL_ART_B", artB);
const [mapL, mapR] = await sliceRow(544, 64, 96, 64, 2);
put("WALL_MAP_L", mapL);
put("WALL_MAP_R", mapR);

// 4. Shelves & plants
put("SHELF_L", await slice(320, 256, 64, 64));
put("SHELF_M", await slice(384, 256, 64, 64));
put("SHELF_R", await slice(448, 256, 64, 64));
put("PLANT_A", await slice(512, 256, 32, 64, T, T, "contain"));
put("PLANT_B", await slice(544, 256, 32, 64, T, T, "contain"));

// 5. Desks & tables
const [dMon, dLap, dNote] = await sliceRow(64, 128, 128, 64, 3);
put("DESK_L_MON", dMon);
put("DESK_M_LAPTOP", dLap);
put("DESK_R_NOTE", dNote);

const [dpL, dpM, dpR] = await sliceRow(320, 128, 128, 64, 3);
put("DESK_PLAIN_L", dpL);
put("DESK_PLAIN_M", dpM);
put("DESK_PLAIN_R", dpR);

const [dfL, dfM, dfR] = await sliceRow(448, 128, 128, 64, 3);
put("DESK_FRONT_L", dfL);
put("DESK_FRONT_M", dfM);
put("DESK_FRONT_R", dfR);

const [mTL, mTM, mTR] = await sliceRow(0, 192, 128, 64, 3);
put("MEET_TL", mTL);
put("MEET_TM", mTM);
put("MEET_TR", mTR);

const [mBL, mBM, mBR] = await sliceRow(576, 128, 128, 64, 3);
put("MEET_BL", mBL);
put("MEET_BM", mBM);
put("MEET_BR", mBR);

put("ROUND_TABLE", await slice(128, 192, 64, 64));
put("DESK_DUAL_MON", await slice(192, 128, 64, 64));
put("DESK_TABLET", await slice(256, 128, 64, 64));

// 6. Seating (pack 32×64 chair sprites to 26×32 centered in 32×32 so chairs are wider than seated avatars)
async function sliceChair(left, top) {
  const chair = await sharp(STUDIO_PNG)
    .extract({ left, top, width: 32, height: 64 })
    .resize(26, 32, { kernel: sharp.kernel.nearest, fit: "fill" })
    .png()
    .toBuffer();
  return sharp({
    create: { width: T, height: T, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: chair, left: 3, top: 0 }])
    .png()
    .toBuffer();
}

put("CHAIR_MOD_D", await sliceChair(192, 192));
put("CHAIR_MOD_U", await sliceChair(224, 192));
put("CHAIR_MOD_R", await sliceChair(288, 192));
put("CHAIR_MOD_L", await sliceChair(256, 192));

put("CHAIR_WOOD_D", await sliceChair(320, 192));
put("CHAIR_WOOD_U", await sliceChair(352, 192));
put("CHAIR_WOOD_R", await sliceChair(416, 192));
put("CHAIR_WOOD_L", await sliceChair(384, 192));

const [srL, srM, srR] = await sliceRow(448, 192, 128, 64, 3);
put("SOFA_RUST_L", srL);
put("SOFA_RUST_M", srM);
put("SOFA_RUST_R", srR);

// Assemble 3 balanced sage cushions (left arm + cushion, seamless middle cushion, cushion + right arm)
put("SOFA_GREEN_L", await slice(576, 192, 48, 64));
put("SOFA_GREEN_M", await slice(584, 192, 40, 64));
put("SOFA_GREEN_R", await slice(624, 192, 48, 64));

// 7. Kitchenette counters
const [cL, cM, cCoffee, cSink, cPlates, cBottles] = await sliceRow(0, 256, 192, 64, 6);
put("COUNTER_L", cL);
put("COUNTER_M", cM);
put("COUNTER_COFFEE", cCoffee);
put("COUNTER_SINK", cSink);
put("COUNTER_PLATES", cPlates);
put("COUNTER_BOTTLES", cBottles);

const [cfL, cfM, cfR] = await sliceRow(192, 256, 128, 64, 3);
put("COUNTER_FRONT_L", cfL);
put("COUNTER_FRONT_M", cfM);
put("COUNTER_FRONT_R", cfR);

// 8. Rugs: crop outer 6px border from interior edges so each 9-slice rug is completely seamless!
async function buildNineSliceRug(left, top, prefix) {
  const b = 6; // border thickness in the 64×64 swatch
  const inner = 64 - b * 2;
  const specs = {
    L: { x: left, y: top, w: 64 - b, h: 64 - b },
    M: { x: left + b, y: top, w: inner, h: 64 - b },
    R: { x: left + b, y: top, w: 64 - b, h: 64 - b },
    ML: { x: left, y: top + b, w: 64 - b, h: inner },
    MM: { x: left + b, y: top + b, w: inner, h: inner },
    MR: { x: left + b, y: top + b, w: 64 - b, h: inner },
    BL: { x: left, y: top + b, w: 64 - b, h: 64 - b },
    BM: { x: left + b, y: top + b, w: inner, h: 64 - b },
    BR: { x: left + b, y: top + b, w: 64 - b, h: 64 - b },
  };
  for (const [suffix, r] of Object.entries(specs)) {
    put(`${prefix}_${suffix}`, await slice(r.x, r.y, r.w, r.h));
  }
}

await buildNineSliceRug(384, 0, "RUG_RUST");
await buildNineSliceRug(448, 0, "RUG_GREEN");
await buildNineSliceRug(576, 0, "RUG_BLUE");
await buildNineSliceRug(704, 0, "RUG_GOLD");

// 9. Standing props
put("LAMP_STAND", await slice(576, 256, 32, 64, T, T, "contain"));
put("PROP_SERVER_RACK", await slice(608, 256, 32, 64, T, T, "contain"));
put("PROP_EASEL", await slice(640, 256, 32, 64, T, T, "contain"));
put("PROP_KANBAN", await slice(672, 256, 32, 64, T, T, "contain"));
put("PROP_WATER_COOLER", await slice(704, 256, 32, 64, T, T, "contain"));

// Preserve only SHADOW_WALL (14) from the previous atlas onto a fresh transparent canvas
// so zero old sprite pixels peek behind transparent tiles.
for (const keepName of ["SHADOW_WALL"]) {
  const idx = IDX[keepName];
  const kept = await sharp(BASE_TILES_PNG)
    .extract({ left: (idx % COLS) * T, top: Math.floor(idx / COLS) * T, width: T, height: T })
    .png()
    .toBuffer();
  put(keepName, kept);
}

await sharp({
  create: {
    width: COLS * T,
    height: ROWS * T,
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  },
})
  .composite(composites)
  .png()
  .toFile(BASE_TILES_PNG);

console.log(
  `Packed ${composites.length} tiles from office-tiles-studio.png -> ${BASE_TILES_PNG} (${COLS * T}x${ROWS * T})`,
);
