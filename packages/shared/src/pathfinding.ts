import { TILE_SIZE } from "./constants";
import { isTileBlocked, type OfficeMap, type Vec2 } from "./map";

const toTile = (v: number) => Math.floor(v / TILE_SIZE);
const centre = (t: number) => t * TILE_SIZE + TILE_SIZE / 2;

/**
 * A* over the tile grid (4 directions). Returns tile-centre waypoints from the tile after `from`
 * up to the tile containing `to`, or [] if the target is a wall or unreachable.
 * Walking tile centres is safe because the avatar box (20 px) fits inside a 32 px tile.
 */
export function findPath(map: OfficeMap, from: Vec2, to: Vec2): Vec2[] {
  const sx = toTile(from.x);
  const sy = toTile(from.y);
  const gx = toTile(to.x);
  const gy = toTile(to.y);
  if (isTileBlocked(map, gx, gy) || (sx === gx && sy === gy)) return [];

  const w = map.tilesWide;
  const idx = (x: number, y: number) => y * w + x;
  const g = new Map<number, number>([[idx(sx, sy), 0]]);
  const prev = new Map<number, number>();
  const open: { i: number; f: number }[] = [{ i: idx(sx, sy), f: 0 }];
  const closed = new Set<number>();
  const h = (x: number, y: number) => Math.abs(x - gx) + Math.abs(y - gy);

  while (open.length > 0) {
    let best = 0;
    for (let k = 1; k < open.length; k++) if (open[k]!.f < open[best]!.f) best = k;
    const cur = open.splice(best, 1)[0]!;
    if (closed.has(cur.i)) continue;
    closed.add(cur.i);
    const cx = cur.i % w;
    const cy = Math.floor(cur.i / w);
    if (cx === gx && cy === gy) {
      const path: Vec2[] = [];
      for (
        let n: number | undefined = cur.i;
        n !== undefined && n !== idx(sx, sy);
        n = prev.get(n)
      ) {
        path.push({ x: centre(n % w), y: centre(Math.floor(n / w)) });
      }
      return path.reverse();
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (isTileBlocked(map, nx, ny)) continue;
      const ni = idx(nx, ny);
      if (closed.has(ni)) continue;
      const ng = g.get(cur.i)! + 1;
      if (ng < (g.get(ni) ?? Infinity)) {
        g.set(ni, ng);
        prev.set(ni, cur.i);
        open.push({ i: ni, f: ng + h(nx, ny) });
      }
    }
  }
  return [];
}
