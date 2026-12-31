import { Client } from "@colyseus/sdk";
import { MSG, OfficeState, type WaveReceivedPayload } from "@nearspace/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

const store = new InMemoryDataStore(false);
const port = 32100 + Math.floor(Math.random() * 500);
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>> | undefined;

beforeAll(async () => {
  server = await startServer(port, { dataStore: store });
}, 30_000);

afterAll(async () => {
  if (server) await server.gracefullyShutdown(false);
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

describe("v3 Phase 4: synced posture, emotes, targeted wave, and speaking level", () => {
  it("syncs sit/type/coffee posture, stands on move, syncs emotes & wave notifications, and voiceLevel", async () => {
    const a = await new Client(wsUrl).joinOrCreate<OfficeState>(
      "office",
      { name: "Alice", avatarId: 1 },
      OfficeState,
    );
    const b = await new Client(wsUrl).joinOrCreate<OfficeState>(
      "office",
      { name: "Bob", avatarId: 2 },
      OfficeState,
    );

    const waves: WaveReceivedPayload[] = [];
    b.onMessage(MSG.waveReceived, (w: WaveReceivedPayload) => waves.push(w));

    // 1. Sit / Type posture syncs to Bob.
    a.send(MSG.posture, { posture: "type", direction: "up" });
    await waitFor(() => b.state.players.get(a.sessionId)?.posture === "type");
    expect(b.state.players.get(a.sessionId)?.direction).toBe("up");

    // Moving automatically stands Alice back up.
    const cur = a.state.players.get(a.sessionId)!;
    a.send(MSG.move, {
      seq: 1,
      epoch: 0,
      x: cur.x + 8,
      y: cur.y,
      direction: "right",
      moving: true,
    });
    await waitFor(() => b.state.players.get(a.sessionId)?.posture === "stand");

    // 2. Targeted wave syncs emote and notifies Bob.
    a.send(MSG.emote, { emote: "wave", targetSessionId: b.sessionId });
    await waitFor(() => b.state.players.get(a.sessionId)?.emote === "wave");
    await waitFor(() => waves.length === 1);
    expect(waves[0]!.fromName).toBe("Alice");

    // 3. Raise hand toggles on and off.
    a.send(MSG.emote, { emote: "raise_hand" });
    await waitFor(() => b.state.players.get(a.sessionId)?.emote === "raise_hand");
    a.send(MSG.emote, { emote: "raise_hand" });
    await waitFor(() => b.state.players.get(a.sessionId)?.emote === "");

    // 4. Real voice level syncs to Bob.
    a.send(MSG.speaking, { level: 74 });
    await waitFor(() => b.state.players.get(a.sessionId)?.voiceLevel === 74);
    a.send(MSG.speaking, { level: 0 });
    await waitFor(() => b.state.players.get(a.sessionId)?.voiceLevel === 0);

    await a.leave(true);
    await b.leave(true);
  });
});
