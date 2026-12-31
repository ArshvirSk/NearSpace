import {
  MOVE_BUDGET_MAX_MS,
  PLAYER_SPEED,
  SERVER_COLLISION_SLACK,
  SPEED_TOLERANCE,
} from "./constants";
import { isBoxBlocked, type OfficeMap, type Vec2 } from "./map";

const SUBSTEP = 4;

/**
 * Move by (dx, dy) with wall sliding: each axis is tried separately, in small steps.
 * Used by the client for prediction. The server validates the result with `validateMove`.
 */
export function moveWithSlide(map: OfficeMap, pos: Vec2, dx: number, dy: number): Vec2 {
  let { x, y } = pos;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / SUBSTEP));
  const sx = dx / steps;
  const sy = dy / steps;
  for (let i = 0; i < steps; i++) {
    if (sx !== 0 && !isBoxBlocked(map, x + sx, y)) x += sx;
    if (sy !== 0 && !isBoxBlocked(map, x, y + sy)) y += sy;
  }
  return { x, y };
}

/** Per-player travel allowance for the server's speed check. */
export interface MoveBudget {
  /** Pixels the player may still travel right now. */
  px: number;
  lastMs: number;
}

export function createMoveBudget(nowMs: number): MoveBudget {
  return { px: 24, lastMs: nowMs };
}

export type MoveRejection = "speed" | "wall" | "bounds";
export type MoveResult = { ok: true } | { ok: false; reason: MoveRejection };

/**
 * Server-side check of a requested move. Accepts if the distance is within what walking at
 * PLAYER_SPEED * SPEED_TOLERANCE allows (with a capped saved allowance) and the straight path
 * crosses no wall. Mutates `budget`.
 */
export function validateMove(
  map: OfficeMap,
  budget: MoveBudget,
  from: Vec2,
  to: Vec2,
  nowMs: number,
): MoveResult {
  const elapsed = Math.min(Math.max(nowMs - budget.lastMs, 0), MOVE_BUDGET_MAX_MS);
  budget.lastMs = nowMs;
  const perMs = (PLAYER_SPEED * SPEED_TOLERANCE) / 1000;
  budget.px = Math.min(budget.px + elapsed * perMs, MOVE_BUDGET_MAX_MS * perMs);

  if (to.x < 0 || to.y < 0 || to.x > map.widthPx || to.y > map.heightPx) {
    return { ok: false, reason: "bounds" };
  }
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  if (dist > budget.px + 1) return { ok: false, reason: "speed" };

  const steps = Math.max(1, Math.ceil(dist / SUBSTEP));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const px = from.x + (to.x - from.x) * t;
    const py = from.y + (to.y - from.y) * t;
    if (isBoxBlocked(map, px, py, SERVER_COLLISION_SLACK)) return { ok: false, reason: "wall" };
  }
  budget.px = Math.max(0, budget.px - dist);
  return { ok: true };
}
