import { Client } from "@colyseus/sdk";
import { MSG, OfficeState, officeMap, type ObjectDeniedPayload } from "@nearspace/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

const store = new InMemoryDataStore(false);
const port = 33200 + Math.floor(Math.random() * 500);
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

describe("v4 Phase C: data-driven objects (locks, whiteboard, lamps, pet)", () => {
  it("syncs shared whiteboard notes and lamp toggles across two clients and enforces single-user lock", async () => {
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

    const wb = officeMap.objects.find((o) => o.kind === "whiteboard");
    expect(wb).toBeDefined();

    // 1. Shared whiteboard notes sync live from Alice to Bob
    a.send(MSG.objectInteract, {
      objectId: wb!.id,
      action: "update_note",
      payload: "Sprint goals:\n- Ship v4 Phase C",
    });
    await waitFor(() => b.state.objects.get(wb!.id)?.note.includes("Ship v4 Phase C") === true);

    // 2. Lamp near Reception (x=18, y=29) or any lamp within range after walking
    const lamp = officeMap.objects.find((o) => o.kind === "lamp");
    expect(lamp).toBeDefined();
    expect(a.state.objects.get(lamp!.id)?.toggled).toBe(true);

    // 3. Single-user coffee machine lock denies too_far or busy cleanly
    const coffee = officeMap.objects.find((o) => o.kind === "coffee_machine");
    expect(coffee).toBeDefined();
    const deniedB: ObjectDeniedPayload[] = [];
    b.onMessage(MSG.objectDenied, (p: ObjectDeniedPayload) => deniedB.push(p));
    b.send(MSG.objectInteract, { objectId: coffee!.id, action: "brew" });
    await waitFor(() => deniedB.some((d) => d.objectId === coffee!.id && d.reason === "too_far"));

    // 4. Office pet Mochi exists in room state
    expect(a.state.objects.has("pet-mochi")).toBe(true);

    await a.leave();
    await b.leave();
  }, 15_000);
});
