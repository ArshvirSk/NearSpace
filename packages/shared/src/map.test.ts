import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AVATAR_COUNT,
  AVATAR_FRAMES,
  DEMO_BOT,
  PLAYER_SPEED,
  SPEED_TOLERANCE,
  TEMPLATE_DEFINITIONS,
  TILE_SIZE,
  areaAt,
  campusMap,
  createMoveBudget,
  findPath,
  getMapForTemplate,
  getMapJsonForTemplate,
  isBoxBlocked,
  isTileBlocked,
  moveWithSlide,
  officeMap as map,
  studioMap,
  validateMove,
  zoneNameAt,
  type TemplateId,
} from "./index";

const tileCentre = (tx: number, ty: number) => ({
  x: tx * TILE_SIZE + TILE_SIZE / 2,
  y: ty * TILE_SIZE + TILE_SIZE / 2,
});

describe("office map", () => {
  it("is 32 px tiles and the spawn is walkable on the open floor", () => {
    expect(map.widthPx).toBe(map.tilesWide * 32);
    expect(isBoxBlocked(map, map.spawn.x, map.spawn.y)).toBe(false);
    expect(areaAt(map, map.spawn.x, map.spawn.y)).toBe("open");
  });
  it("blocks walls and desks but not the entrance gap", () => {
    expect(isTileBlocked(map, 0, 0)).toBe(true);
    expect(isTileBlocked(map, 4, 4)).toBe(true); // desk
    expect(isTileBlocked(map, 23, 31)).toBe(false); // entrance gap
    expect(isTileBlocked(map, -1, 5)).toBe(true); // outside the map
  });
  it("detects private rooms by position; doorways belong to the open floor", () => {
    const a = tileCentre(33, 5);
    const b = tileCentre(41, 5);
    const door = tileCentre(32, 9);
    expect(areaAt(map, a.x, a.y)).toBe("room-a");
    expect(areaAt(map, b.x, b.y)).toBe("room-b");
    expect(areaAt(map, door.x, door.y)).toBe("open");
    expect(zoneNameAt(map, a.x, a.y)).toBe("Meeting room A");
  });
  it("lets you walk from the spawn to both rooms, focus zone, cafeteria, lounge, and demo bot", () => {
    expect(isBoxBlocked(map, DEMO_BOT.x, DEMO_BOT.y)).toBe(false);
    expect(map.doors.length).toBe(2);
    expect(map.areas.some((a) => a.name === "Focus Zone")).toBe(true);
    for (const [tx, ty] of [
      [31, 2],
      [45, 2],
      [34, 24],
      [3, 9],
      [32, 18],
      [41, 19],
    ] as const) {
      const path = findPath(map, map.spawn, tileCentre(tx, ty));
      expect(path.length, `target ${tx},${ty}`).toBeGreaterThan(0);
      for (const p of path) expect(isBoxBlocked(map, p.x, p.y)).toBe(false);
    }
  });
});

describe("studio map (26x18)", () => {
  it("is 26x18, has walkable spawn, private Meeting room A, and reachable areas", () => {
    expect(studioMap.tilesWide).toBe(26);
    expect(studioMap.tilesHigh).toBe(18);
    expect(isBoxBlocked(studioMap, studioMap.spawn.x, studioMap.spawn.y)).toBe(false);
    expect(areaAt(studioMap, studioMap.spawn.x, studioMap.spawn.y)).toBe("open");
    const roomA = tileCentre(21, 5);
    expect(areaAt(studioMap, roomA.x, roomA.y)).toBe("room-a");
    expect(studioMap.doors.length).toBe(1);
    for (const [tx, ty] of [
      [3, 4], // Engineering chair
      [3, 14], // Design chair
      [12, 6], // Central Lounge chair
      [20, 3], // Meeting room A north chair (behind table)
      [20, 6], // Meeting room A south chair (in front of table)
      [20, 15], // Coffee bar bistro chair
    ] as const) {
      const path = findPath(studioMap, studioMap.spawn, tileCentre(tx, ty));
      expect(path.length, `studio target ${tx},${ty}`).toBeGreaterThan(0);
      for (const p of path) expect(isBoxBlocked(studioMap, p.x, p.y)).toBe(false);
    }
  });
});

describe("all templates: real furniture in every area & reachable spawns", () => {
  it("gives Campus its own 56x38 map with 2 meeting rooms, Town Hall, and 8 teams", () => {
    expect(campusMap.tilesWide).toBe(56);
    expect(campusMap.tilesHigh).toBe(38);
    expect(isBoxBlocked(campusMap, campusMap.spawn.x, campusMap.spawn.y)).toBe(false);
    const a = tileCentre(39, 7);
    const b = tileCentre(49, 7);
    expect(areaAt(campusMap, a.x, a.y)).toBe("room-a");
    expect(areaAt(campusMap, b.x, b.y)).toBe("room-b");
  });

  for (const tplId of ["studio", "company", "campus"] as TemplateId[]) {
    it(`${tplId}: every slot has real furniture and a reachable walkable spawn`, () => {
      const m = getMapForTemplate(tplId);
      const json = getMapJsonForTemplate(tplId);
      const furnitureLayer = json.layers.find(
        (l) => l.type === "tilelayer" && l.name === "furniture",
      );
      const chairsLayer = json.layers.find((l) => l.type === "tilelayer" && l.name === "chairs");
      expect(furnitureLayer?.type).toBe("tilelayer");
      const fData =
        furnitureLayer && furnitureLayer.type === "tilelayer" ? furnitureLayer.data : [];
      const cData = chairsLayer && chairsLayer.type === "tilelayer" ? chairsLayer.data : [];

      for (const slot of TEMPLATE_DEFINITIONS[tplId].slots) {
        expect(isBoxBlocked(m, slot.spawnX, slot.spawnY), `${tplId}/${slot.id} spawn`).toBe(false);
        if (Math.hypot(slot.spawnX - m.spawn.x, slot.spawnY - m.spawn.y) > TILE_SIZE) {
          const path = findPath(m, m.spawn, { x: slot.spawnX, y: slot.spawnY });
          expect(path.length, `${tplId}/${slot.id} reachable`).toBeGreaterThan(0);
        }

        const x0 = Math.floor(slot.x / TILE_SIZE);
        const y0 = Math.floor(slot.y / TILE_SIZE);
        const x1 = Math.floor((slot.x + slot.width) / TILE_SIZE) - 1;
        const y1 = Math.floor((slot.y + slot.height) / TILE_SIZE) - 1;
        let furnishedTiles = 0;
        for (let ty = y0; ty <= y1; ty++) {
          for (let tx = x0; tx <= x1; tx++) {
            const idx = ty * m.tilesWide + tx;
            if ((fData[idx] ?? 0) > 0 || (cData[idx] ?? 0) > 0) furnishedTiles++;
          }
        }
        expect(furnishedTiles, `${tplId}/${slot.id} furniture count`).toBeGreaterThan(0);
      }
    });
  }
});

describe("moveWithSlide", () => {
  it("never enters a wall and slides along it", () => {
    // Stand next to the left outer wall (tile x=0), push left and down.
    const start = { x: 32 + 10 + 1, y: 6 * 32 + 16 };
    const end = moveWithSlide(map, start, -40, 30);
    expect(isBoxBlocked(map, end.x, end.y)).toBe(false);
    expect(end.x).toBeGreaterThanOrEqual(42 - 1);
    expect(end.y).toBeGreaterThan(start.y);
  });
});

describe("validateMove", () => {
  const start = tileCentre(23, 26);
  const perSecond = PLAYER_SPEED * SPEED_TOLERANCE;

  it("accepts walking speed", () => {
    const b = createMoveBudget(0);
    const to = { x: start.x, y: start.y - PLAYER_SPEED * 0.066 };
    expect(validateMove(map, b, start, to, 66)).toEqual({ ok: true });
  });
  it("rejects a teleport", () => {
    const b = createMoveBudget(0);
    const to = { x: start.x, y: start.y - 300 };
    expect(validateMove(map, b, start, to, 66)).toEqual({ ok: false, reason: "speed" });
  });
  it("rejects a sustained speed hack at 2x even in small steps", () => {
    const b = createMoveBudget(0);
    let pos = start;
    let rejected = 0;
    for (let i = 1; i <= 30; i++) {
      const to = { x: pos.x, y: pos.y - PLAYER_SPEED * 2 * 0.066 };
      const r = validateMove(map, b, pos, to, i * 66);
      if (r.ok) pos = to;
      else rejected++;
    }
    expect(rejected).toBeGreaterThan(10);
    // Total progress cannot exceed what the allowance gives over 2 s.
    expect(start.y - pos.y).toBeLessThanOrEqual(perSecond * 2 + 30);
  });
  it("does not let idle time bank unlimited allowance", () => {
    const b = createMoveBudget(0);
    const to = { x: start.x, y: start.y - 250 };
    expect(validateMove(map, b, start, to, 60_000)).toEqual({ ok: false, reason: "speed" });
  });
  it("rejects a move through a wall even when the speed is fine", () => {
    // Desk at tile (5,4). Stand just right of it at (6,4) and step left into it.
    const from = tileCentre(6, 4);
    const to = { x: from.x - 20, y: from.y };
    const b = createMoveBudget(0);
    b.px = 1000;
    expect(validateMove(map, b, from, to, 0)).toEqual({ ok: false, reason: "wall" });
  });
  it("rejects positions outside the map", () => {
    const b = createMoveBudget(0);
    b.px = 1e6;
    expect(validateMove(map, b, start, { x: -5, y: 10 }, 0)).toEqual({
      ok: false,
      reason: "bounds",
    });
  });
});

describe("findPath", () => {
  it("returns nothing for a wall target or the same tile", () => {
    expect(findPath(map, map.spawn, tileCentre(0, 0))).toEqual([]);
    expect(findPath(map, map.spawn, map.spawn)).toEqual([]);
  });
});

describe("assets", () => {
  it("avatar sheet has AVATAR_COUNT avatars of AVATAR_FRAMES frames", () => {
    const png = readFileSync(
      fileURLToPath(new URL("../../../apps/web/public/assets/avatars.png", import.meta.url)),
    );
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    expect(width).toBe(AVATAR_FRAMES * 32);
    expect(height).toBe(AVATAR_COUNT * 4 * 32);
    expect(Math.max(width, height)).toBeLessThanOrEqual(2048);
  });

  it("pets and props sheets match expected sprite dimensions", () => {
    const petsPng = readFileSync(
      fileURLToPath(new URL("../../../apps/web/public/assets/pets.png", import.meta.url)),
    );
    expect(petsPng.readUInt32BE(16)).toBe(12 * 48);
    expect(petsPng.readUInt32BE(20)).toBe(8 * 48);

    const propsPng = readFileSync(
      fileURLToPath(new URL("../../../apps/web/public/assets/props.png", import.meta.url)),
    );
    expect(propsPng.readUInt32BE(16)).toBe(4 * 48);
    expect(propsPng.readUInt32BE(20)).toBe(10 * 48);
  });
});
