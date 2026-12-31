import { Room, ServerError, type Client } from "@colyseus/core";
import {
  MAX_PEOPLE_PER_OFFICE,
  MSG,
  OfficeState,
  PlayerState,
  areaAt,
  createMoveBudget,
  isBoxBlocked,
  joinOptionsSchema,
  moveMessageSchema,
  officeMap,
  validateMove,
  type JoinOptions,
  type MoveBudget,
  type MoveCorrection,
} from "@nearspace/shared";

interface Motion {
  budget: MoveBudget;
  /** Moves tagged with an older epoch are dropped. Bumped on every correction. */
  epoch: number;
}

/** Picks a free spot at or near the spawn so two joiners do not stack on one pixel. */
function pickSpawn(taken: { x: number; y: number }[]) {
  const { x, y } = officeMap.spawn;
  for (let ring = 0; ring < 6; ring++) {
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const px = x + Math.cos(angle) * ring * 28;
      const py = y + Math.sin(angle) * ring * 28;
      const crowded = taken.some((t) => Math.hypot(t.x - px, t.y - py) < 24);
      if (!crowded && !isBoxBlocked(officeMap, px, py)) return { x: px, y: py };
    }
  }
  return { x, y };
}

export class OfficeRoom extends Room<{ state: OfficeState }> {
  override maxClients = MAX_PEOPLE_PER_OFFICE;
  /** Offices are created explicitly, so an empty one must not vanish (and a full one must not fork). */
  override autoDispose = false;
  override state = new OfficeState();
  private motion = new Map<string, Motion>();

  override onCreate(options?: { roomId?: string }) {
    if (options?.roomId) this.roomId = options.roomId;
    this.patchRate = 50;
    this.maxMessagesPerSecond = 40;

    this.onMessage(MSG.move, (client, raw: unknown) => {
      const player = this.state.players.get(client.sessionId);
      const motion = this.motion.get(client.sessionId);
      if (!player || !motion) return;

      const parsed = moveMessageSchema.safeParse(raw);
      if (!parsed.success) return; // malformed: ignore
      const msg = parsed.data;
      if (msg.epoch !== motion.epoch) return; // stale, sent before our last correction

      const result = validateMove(
        officeMap,
        motion.budget,
        { x: player.x, y: player.y },
        { x: msg.x, y: msg.y },
        Date.now(),
      );
      if (!result.ok) {
        motion.epoch += 1;
        const fix: MoveCorrection = { epoch: motion.epoch, x: player.x, y: player.y };
        client.send(MSG.moveCorrect, fix);
        console.log(`move rejected session=${client.sessionId} reason=${result.reason}`);
        return;
      }
      player.x = msg.x;
      player.y = msg.y;
      player.direction = msg.direction;
      player.moving = msg.moving;
      player.areaId = areaAt(officeMap, msg.x, msg.y);
    });
  }

  /** Validates the join options before a seat is used. */
  override onAuth(_client: Client, options: unknown): JoinOptions {
    const parsed = joinOptionsSchema.safeParse(options);
    if (!parsed.success) throw new ServerError(400, "invalid_join_options");
    return parsed.data;
  }

  override onJoin(client: Client, _options: unknown, auth: JoinOptions) {
    const taken = [...this.state.players.values()].map((p) => ({ x: p.x, y: p.y }));
    const spot = pickSpawn(taken);
    const player = new PlayerState();
    player.userId = client.sessionId; // replaced by the Supabase user id in Phase 4
    player.name = auth.name;
    player.avatarId = auth.avatarId;
    player.x = spot.x;
    player.y = spot.y;
    player.areaId = areaAt(officeMap, spot.x, spot.y);
    this.state.players.set(client.sessionId, player);
    this.motion.set(client.sessionId, { budget: createMoveBudget(Date.now()), epoch: 0 });
    console.log(`join session=${client.sessionId} people=${this.state.players.size}`);
  }

  override onLeave(client: Client, code?: number) {
    this.state.players.delete(client.sessionId);
    this.motion.delete(client.sessionId);
    console.log(`leave session=${client.sessionId} code=${code ?? "n/a"}`);
  }
}
