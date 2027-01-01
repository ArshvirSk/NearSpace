import { Client } from "@colyseus/sdk";
import {
  MSG,
  OfficeState,
  TILE_SIZE,
  floorDataFromTemplate,
  type ServerErrorPayload,
} from "@nearspace/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

const store = new InMemoryDataStore(true);
const port = 33100 + Math.floor(Math.random() * 500);
const baseHttp = `http://localhost:${port}`;
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>> | undefined;
const OFFICE_ID = "office-v5-a";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await sleep(25);
  }
  throw new Error("waitFor timed out");
}

beforeAll(async () => {
  store.tokens.set("owner-token", { userId: "owner-1", isAnonymous: false });
  store.tokens.set("member-token", { userId: "member-1", isAnonymous: false });

  // Place a new swivel chair right beside Studio's spawn (13, 15) at (12, 15) so a joiner can claim it immediately
  const floorData = {
    ...floorDataFromTemplate("studio"),
    placedObjects: [
      {
        id: "placed-chair-1",
        catalogId: "chair_swivel",
        tx: 12,
        ty: 15,
        rotation: "up" as const,
        color: "charcoal",
      },
      {
        id: "placed-table-1",
        catalogId: "table_round",
        tx: 12,
        ty: 14,
        rotation: "down" as const,
        color: "oak",
      },
    ],
  };

  store.offices.set(OFFICE_ID, {
    id: OFFICE_ID,
    ownerId: "owner-1",
    name: "FloorData Studio",
    inviteCode: "floordata-studio",
    isDemo: false,
    templateId: "studio",
    floorTheme: "warm",
    maxPeople: 10,
    layoutConfig: {
      slots: {},
      floorData,
    },
  });

  server = await startServer(port, { dataStore: store });
}, 30_000);

afterAll(async () => {
  if (server) await server.gracefullyShutdown(false);
});

describe("v5 Phase A: server compiles FloorData and blocks non-owner edits", () => {
  it("allows claiming a dynamically placed catalog chair and rejects non-owner layout edits", async () => {
    const res = await fetch(`${baseHttp}/offices/floordata-studio`);
    expect(res.status).toBe(200);
    const { roomId } = (await res.json()) as { roomId: string };

    const member = await new Client(wsUrl).joinById<OfficeState>(
      roomId,
      {
        name: "Bob",
        avatarId: 2,
        accessToken: "member-token",
      },
      OfficeState,
    );

    await waitFor(() => member.state.players.has(member.sessionId));

    // 1. Dynamically placed chair at (12, 15) is a real server-authoritative seat!
    member.send(MSG.seatClaim, { seatId: "seat-placed-chair-1" });
    await waitFor(() => member.state.seats.get("seat-placed-chair-1") === member.sessionId);
    expect(member.state.players.get(member.sessionId)?.seatId).toBe("seat-placed-chair-1");

    // 2. Normal member CANNOT edit office entry or slots even with a modified client
    const errors: ServerErrorPayload[] = [];
    member.onMessage(MSG.error, (e: ServerErrorPayload) => errors.push(e));
    member.send(MSG.ownerEntrySet, { x: 12 * TILE_SIZE + 16, y: 15 * TILE_SIZE + 16 });
    member.send(MSG.ownerSlotUpdate, { slotId: "team-1", name: "Hacked" });
    await waitFor(() => errors.length >= 1);
    expect(errors.some((e) => e.code === "forbidden")).toBe(true);

    await member.leave();
  });
});
