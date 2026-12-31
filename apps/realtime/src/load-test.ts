import { monitorEventLoopDelay } from "node:perf_hooks";
import { Client, type Room } from "@colyseus/sdk";
import {
  MAX_PEOPLE_HARD_CAP,
  MOVE_SEND_HZ,
  MSG,
  OfficeState,
  PLAYER_SPEED,
  moveWithSlide,
  officeMap,
  type MoveCorrection,
} from "@nearspace/shared";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

const CLIENT_COUNT = MAX_PEOPLE_HARD_CAP; // 40
const DURATION_MS = 5000;
const TICK_MS = Math.round(1000 / MOVE_SEND_HZ);
const PORT = 31990;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx]!;
}

async function runLoadTest() {
  const store = new InMemoryDataStore(true);
  const officeId = "campus-load";
  const inviteCode = "campus40";
  store.offices.set(officeId, {
    id: officeId,
    ownerId: "owner-load",
    name: "Campus 40 Load Test",
    inviteCode,
    isDemo: false,
    templateId: "campus",
    floorTheme: "warm",
    maxPeople: CLIENT_COUNT,
    layoutConfig: { slots: {} },
  });
  for (let i = 0; i <= CLIENT_COUNT; i++) {
    store.tokens.set(`tok-${i}`, { userId: `user-${i}`, isAnonymous: true });
  }

  const memStart = process.memoryUsage();
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();

  const server = await startServer(PORT, { dataStore: store });
  const baseHttp = `http://localhost:${PORT}`;
  const wsUrl = `ws://localhost:${PORT}`;

  try {
    const res = await fetch(`${baseHttp}/offices/${inviteCode}`);
    if (!res.ok) throw new Error(`resolve failed: ${res.status}`);
    const { roomId } = (await res.json()) as { roomId: string };

    // 1. Connect 40 concurrent clients and measure join latency
    const joinLatencies: number[] = [];
    const rooms: Room<OfficeState>[] = [];
    const positions = new Map<
      string,
      { x: number; y: number; vx: number; vy: number; epoch: number; seq: number }
    >();
    let corrections = 0;
    let movesSent = 0;
    let chatsSent = 0;

    await Promise.all(
      Array.from({ length: CLIENT_COUNT }, async (_, i) => {
        const t0 = performance.now();
        const r = await new Client(wsUrl).joinById<OfficeState>(
          roomId,
          {
            name: `Bot_${i + 1}`,
            avatarId: i % 14,
            accessToken: `tok-${i}`,
            inviteCode,
          },
          OfficeState,
        );
        joinLatencies.push(performance.now() - t0);
        r.onMessage(MSG.officeConfig, () => {});
        r.onMessage(MSG.chatHistory, () => {});
        r.onMessage(MSG.chatNew, () => {});
        r.onMessage(MSG.error, () => {});
        r.onMessage(MSG.moveCorrect, (fix: MoveCorrection) => {
          corrections += 1;
          const st = positions.get(r.sessionId);
          if (st) {
            st.x = fix.x;
            st.y = fix.y;
            st.epoch = fix.epoch;
          }
        });
        rooms.push(r);
      }),
    );

    // Wait briefly for initial state patch so all clients have their spawn coordinates
    await new Promise((r) => setTimeout(r, 250));
    const converged = rooms.every((r) => r.state.players.size === CLIENT_COUNT);

    // Confirm 41st client is rejected by maxClients cap
    let capRejected = false;
    try {
      const extra = await new Client(wsUrl).joinById<OfficeState>(
        roomId,
        {
          name: "Overflow_41",
          avatarId: 0,
          accessToken: `tok-${CLIENT_COUNT}`,
          inviteCode,
        },
        OfficeState,
      );
      await extra.leave(true);
    } catch {
      capRejected = true;
    }

    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i]!;
      const p = r.state.players.get(r.sessionId);
      const angle = (i / rooms.length) * Math.PI * 2;
      positions.set(r.sessionId, {
        x: p?.x ?? officeMap.spawn.x,
        y: p?.y ?? officeMap.spawn.y,
        vx: Math.cos(angle),
        vy: Math.sin(angle),
        epoch: 0,
        seq: 0,
      });
    }

    // 2. Drive all 40 clients at 15 Hz movement + periodic chat for DURATION_MS
    const simStart = performance.now();
    let tickCount = 0;
    while (performance.now() - simStart < DURATION_MS) {
      const dt = TICK_MS / 1000;
      for (let i = 0; i < rooms.length; i++) {
        const r = rooms[i]!;
        const st = positions.get(r.sessionId)!;
        const next = moveWithSlide(
          officeMap,
          { x: st.x, y: st.y },
          st.vx * PLAYER_SPEED * 0.65 * dt,
          st.vy * PLAYER_SPEED * 0.65 * dt,
        );
        // Bounce gently when hitting an obstacle
        if (next.x === st.x && next.y === st.y) {
          st.vx = -st.vx;
          st.vy = -st.vy;
        } else {
          st.x = next.x;
          st.y = next.y;
        }
        r.send(MSG.move, {
          seq: st.seq++,
          epoch: st.epoch,
          x: st.x,
          y: st.y,
          direction:
            Math.abs(st.vx) > Math.abs(st.vy)
              ? st.vx < 0
                ? "left"
                : "right"
              : st.vy < 0
                ? "up"
                : "down",
          moving: true,
        });
        movesSent += 1;

        if (tickCount % 30 === 0 && i < 5) {
          r.send(MSG.chat, { scope: "office", body: `ping ${tickCount}` });
          chatsSent += 1;
        }
      }
      tickCount += 1;
      await new Promise((r) => setTimeout(r, TICK_MS));
    }

    // Clean disconnect
    await Promise.all(rooms.map((r) => r.leave(true)));
    loop.disable();
    const memEnd = process.memoryUsage();
    joinLatencies.sort((a, b) => a - b);

    const report = {
      clients: CLIENT_COUNT,
      cap41Rejected: capRejected,
      allConverged40: converged,
      joinMsAvg: Number(
        (joinLatencies.reduce((a, b) => a + b, 0) / joinLatencies.length).toFixed(1),
      ),
      joinMsP95: Number(percentile(joinLatencies, 95).toFixed(1)),
      joinMsMax: Number((joinLatencies.at(-1) ?? 0).toFixed(1)),
      durationMs: DURATION_MS,
      movesSent,
      chatsSent,
      corrections,
      eventLoopP95Ms: Number((loop.percentile(95) / 1e6).toFixed(2)),
      eventLoopMaxMs: Number((loop.max / 1e6).toFixed(2)),
      heapDeltaMB: Number(((memEnd.heapUsed - memStart.heapUsed) / (1024 * 1024)).toFixed(1)),
      rssMB: Number((memEnd.rss / (1024 * 1024)).toFixed(1)),
    };

    console.log("LOAD_TEST_REPORT:", JSON.stringify(report, null, 2));
    if (!capRejected || !converged) {
      process.exitCode = 1;
    }
  } finally {
    await server.gracefullyShutdown(false);
  }
}

void runLoadTest();
