import { Client } from "@colyseus/sdk";
import { MSG, OfficeState, officeMap, type SeatDeniedPayload } from "@nearspace/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

const store = new InMemoryDataStore(false);
const port = 32600 + Math.floor(Math.random() * 500);
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>> | undefined;

beforeAll(async () => {
  server = await startServer(port, { dataStore: store });
}, 30_000);

afterAll(async () => {
  if (server) await server.gracefullyShutdown(false);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await sleep(25);
  }
  throw new Error("waitFor timed out");
}

describe("v4 Phase A: atomic server seat claims and release", () => {
  it("claims a seat atomically, denies a second contender with 'taken', and releases on seatLeave/leave", async () => {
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

    // Reception waiting nook chair at (25, 27) is right next to spawn (23.5, 27.5) — within 84 px!
    const nearChair = officeMap.seats.find((s) => s.id === "chair-25-27");
    expect(nearChair).toBeDefined();

    const deniedA: SeatDeniedPayload[] = [];
    const deniedB: SeatDeniedPayload[] = [];
    a.onMessage(MSG.seatDenied, (p: SeatDeniedPayload) => deniedA.push(p));
    b.onMessage(MSG.seatDenied, (p: SeatDeniedPayload) => deniedB.push(p));

    // Both try to claim the exact same seat simultaneously
    a.send(MSG.seatClaim, { seatId: nearChair!.id });
    b.send(MSG.seatClaim, { seatId: nearChair!.id });

    await waitFor(() => a.state.seats.has(nearChair!.id));
    await sleep(120);

    const winnerId = a.state.seats.get(nearChair!.id);
    expect([a.sessionId, b.sessionId]).toContain(winnerId);

    const loserDenied = winnerId === a.sessionId ? deniedB : deniedA;
    expect(loserDenied.some((d) => d.seatId === nearChair!.id && d.reason === "taken")).toBe(true);

    // Winner stands up via seatLeave -> seat is freed immediately
    const winner = winnerId === a.sessionId ? a : b;
    const loser = winnerId === a.sessionId ? b : a;
    winner.send(MSG.seatLeave, {});
    await waitFor(() => !a.state.seats.has(nearChair!.id));
    expect(a.state.players.get(winner.sessionId)?.seatId).toBe("");

    // Loser claims the freed seat
    loser.send(MSG.seatClaim, { seatId: nearChair!.id });
    await waitFor(() => a.state.seats.get(nearChair!.id) === loser.sessionId);

    // Loser leaves -> seat is released automatically (observe from the still-connected winner)
    await loser.leave();
    await waitFor(() => !winner.state.seats.has(nearChair!.id));

    await winner.leave();
  }, 15_000);
});
