import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AVATAR_COUNT,
  AVATAR_FRAMES,
  DEMO_BOT,
  PLAYER_SPEED,
  SPEED_TOLERANCE,
  TILE_SIZE,
  areaAt,
  createMoveBudget,
  findPath,
  isBoxBlocked,
  isTileBlocked,
  moveWithSlide,
  officeMap as map,
  studioMap,
  validateMove,
  zoneNameAt,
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
      [3, 8],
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
    // Desk at tile (4,4)-(6,5). Stand just left of it and step into it.
    const from = tileCentre(3, 4);
    const to = { x: from.x + 20, y: from.y };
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
  it("v2 avatar sheet has AVATAR_COUNT avatars of AVATAR_FRAMES frames", () => {
    const png = readFileSync(
      fileURLToPath(new URL("../../../apps/web/public/assets/avatars-v2.png", import.meta.url)),
    );
    expect(png.readUInt32BE(16)).toBe(AVATAR_COUNT * AVATAR_FRAMES * 32);
    expect(png.readUInt32BE(20)).toBe(4 * 32);
  });
});
