import { Client, type Room } from "@colyseus/sdk";
import {
  MAX_PEOPLE_PER_OFFICE,
  MSG,
  OfficeState,
  officeMap,
  type MoveCorrection,
} from "@nearspace/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAIN_OFFICE_ID, startServer } from "./server";

const port = 25670 + Math.floor(Math.random() * 1000);
let server: Awaited<ReturnType<typeof startServer>>;
const url = `ws://localhost:${port}`;

beforeAll(async () => {
  server = await startServer(port);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await sleep(20);
  }
  throw new Error("waitFor timed out");
}

interface TestClient {
  room: Room<OfficeState>;
  epoch: number;
  corrections: MoveCorrection[];
  seq: number;
  pos: () => { x: number; y: number };
  move: (x: number, y: number) => void;
  /** Walk to (x, y) in 9 px steps every 66 ms (about 136 px/s, under the speed limit). */
  walk: (x: number, y: number) => Promise<void>;
}

async function join(name = "Tester", avatarId = 0): Promise<TestClient> {
  const room = await new Client(url).joinById<OfficeState>(
    MAIN_OFFICE_ID,
    { name, avatarId },
    OfficeState,
  );
  const c: TestClient = {
    room,
    epoch: 0,
    corrections: [],
    seq: 0,
    pos: () => {
      const p = room.state.players.get(room.sessionId);
      return { x: p?.x ?? NaN, y: p?.y ?? NaN };
    },
    move: (x, y) => {
      room.send(MSG.move, { seq: c.seq++, epoch: c.epoch, x, y, direction: "up", moving: true });
    },
    walk: async (x, y) => {
      let cur = c.pos();
      while (Math.hypot(x - cur.x, y - cur.y) > 0.5) {
        const d = Math.hypot(x - cur.x, y - cur.y);
        const step = Math.min(9, d);
        cur = { x: cur.x + ((x - cur.x) / d) * step, y: cur.y + ((y - cur.y) / d) * step };
        c.move(cur.x, cur.y);
        await sleep(66);
      }
    },
  };
  room.onMessage(MSG.moveCorrect, (fix: MoveCorrection) => {
    c.corrections.push(fix);
    c.epoch = fix.epoch;
  });
  await waitFor(() => room.state.players.has(room.sessionId));
  return c;
}

describe("OfficeRoom", () => {
  it("spawns a joiner on the open floor with their name and avatar", async () => {
    const a = await join("Asha", 3);
    const p = a.room.state.players.get(a.room.sessionId)!;
    expect(p.name).toBe("Asha");
    expect(p.avatarId).toBe(3);
    expect(p.areaId).toBe("open");
    expect(Math.hypot(p.x - officeMap.spawn.x, p.y - officeMap.spawn.y)).toBeLessThan(200);
    await a.room.leave();
  });

  it("rejects invalid join options", async () => {
    await expect(
      new Client(url).joinById(MAIN_OFFICE_ID, { name: "", avatarId: 99 }, OfficeState),
    ).rejects.toBeTruthy();
  });

  it("shows one client's legal movement to another", async () => {
    const a = await join("A");
    const b = await join("B");
    await waitFor(() => b.room.state.players.has(a.room.sessionId));
    const start = a.pos();
    await a.walk(start.x, start.y - 54);
    const seenByB = () => b.room.state.players.get(a.room.sessionId)!;
    await waitFor(() => Math.abs(seenByB().y - (start.y - 54)) < 1);
    expect(a.corrections).toHaveLength(0);
    await a.room.leave();
    await b.room.leave();
  });

  it("corrects a teleport and keeps the server position", async () => {
    const a = await join("Tele");
    const start = a.pos();
    a.move(start.x, start.y - 400);
    await waitFor(() => a.corrections.length > 0);
    expect(a.corrections[0]!.x).toBeCloseTo(start.x);
    expect(a.corrections[0]!.y).toBeCloseTo(start.y);
    expect(a.pos().y).toBeCloseTo(start.y);
    // A stale in-flight move (old epoch) is ignored and causes no second correction.
    a.room.send(MSG.move, {
      seq: 99,
      epoch: 0,
      x: start.x,
      y: start.y - 400,
      direction: "up",
      moving: true,
    });
    await sleep(150);
    expect(a.corrections).toHaveLength(1);
    await a.room.leave();
  });

  it("blocks a move into a wall", async () => {
    const a = await join("Wall");
    // Walk to just above the bottom wall at tile column 21 (the entrance gap is 22-25).
    await a.walk(21.5 * 32, 30 * 32);
    expect(a.corrections).toHaveLength(0);
    const before = a.pos();
    a.move(before.x, before.y + 30); // would put the box inside the wall row
    await waitFor(() => a.corrections.length > 0);
    expect(a.pos().y).toBeCloseTo(before.y);
    await a.room.leave();
  });

  it("limits a speed hack to roughly walking speed", async () => {
    const a = await join("Fast");
    const start = a.pos();
    const t0 = Date.now();
    let y = start.y;
    for (let i = 0; i < 20; i++) {
      y -= 27; // about 3x walking speed at 66 ms steps
      a.move(start.x, y);
      await sleep(66);
    }
    await sleep(200);
    const seconds = (Date.now() - t0) / 1000;
    const moved = start.y - a.pos().y;
    expect(a.corrections.length).toBeGreaterThan(0);
    expect(moved).toBeLessThan(180 * 1.25 * seconds + 24 + 5);
    await a.room.leave();
  });

  it("enforces the 15-person limit", async () => {
    const clients: TestClient[] = [];
    for (let i = 0; i < MAX_PEOPLE_PER_OFFICE; i++) clients.push(await join(`P${i}`));
    await expect(
      new Client(url).joinById(MAIN_OFFICE_ID, { name: "Extra", avatarId: 0 }, OfficeState),
    ).rejects.toBeTruthy();
    await Promise.all(clients.map((c) => c.room.leave()));
  }, 20000);
});
