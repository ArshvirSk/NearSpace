import { Client } from "@colyseus/sdk";
import { MSG, OfficeState, type IdlePayload } from "@nearspace/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAIN_OFFICE_ID, startServer } from "./server";
import { InMemoryDataStore } from "./store";

const port = 27670 + Math.floor(Math.random() * 1000);
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>>;

beforeAll(async () => {
  server = await startServer(port, {
    dataStore: new InMemoryDataStore(false),
    roomLimits: {
      idleTimeoutMs: 400,
      idleCheckMs: 100,
      reconnectWindowS: 5,
    },
  });
});

afterAll(async () => {
  await server.gracefullyShutdown(false);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await sleep(20);
  }
  throw new Error("waitFor timed out");
}

describe("Phase 5 reconnect and idle limits", () => {
  it("preserves player position and session across an unexpected drop and reconnect", async () => {
    const client = new Client(wsUrl);
    const room = await client.joinById<OfficeState>(
      MAIN_OFFICE_ID,
      { name: "Dropper", avatarId: 1 },
      OfficeState,
    );
    room.reconnection.enabled = false; // We'll call client.reconnect() explicitly.
    await waitFor(() => room.state.players.has(room.sessionId));

    const start = room.state.players.get(room.sessionId)!;
    const movedY = start.y - 36;
    let seq = 0;
    for (let y = start.y; y > movedY; y -= 9) {
      room.send(MSG.move, {
        seq: seq++,
        epoch: 0,
        x: start.x,
        y: Math.max(movedY, y - 9),
        direction: "up",
        moving: true,
      });
      await sleep(66);
    }
    await waitFor(() => Math.abs(room.state.players.get(room.sessionId)!.y - movedY) < 2);

    const token = room.reconnectionToken;
    const oldSessionId = room.sessionId;
    const savedX = room.state.players.get(oldSessionId)!.x;
    const savedY = room.state.players.get(oldSessionId)!.y;

    // Simulate an unconsented network drop by closing the raw WebSocket.
    room.connection.close(4001);
    await sleep(150);

    const rejoined = await client.reconnect<OfficeState>(token, OfficeState);
    await waitFor(() => rejoined.state.players.has(rejoined.sessionId));
    expect(rejoined.sessionId).toBe(oldSessionId);
    const after = rejoined.state.players.get(rejoined.sessionId)!;
    expect(after.x).toBeCloseTo(savedX, 1);
    expect(after.y).toBeCloseTo(savedY, 1);
    await rejoined.leave();
  });

  it("disconnects idle players with an idle message and allows activity heartbeats to keep them connected", async () => {
    const client = new Client(wsUrl);
    const room = await client.joinById<OfficeState>(
      MAIN_OFFICE_ID,
      { name: "IdleUser", avatarId: 2 },
      OfficeState,
    );
    room.reconnection.enabled = false;
    await waitFor(() => room.state.players.has(room.sessionId));

    let idleMsg: IdlePayload | undefined;
    room.onMessage(MSG.idle, (p: IdlePayload) => {
      idleMsg = p;
    });

    // Keep alive for 300 ms with activity heartbeats — should stay connected.
    for (let i = 0; i < 3; i++) {
      await sleep(100);
      room.send(MSG.activity, {});
    }
    expect(idleMsg).toBeUndefined();

    // Stop sending activity — server should send MSG.idle and disconnect.
    await waitFor(() => idleMsg !== undefined, 2000);
    expect(idleMsg?.reason.toLowerCase()).toContain("inactivity");
  });
});
