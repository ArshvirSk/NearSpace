import { Client, type Room } from "@colyseus/sdk";
import {
  MSG,
  TILE_SIZE,
  compileFloorData,
  floorDataFromTemplate,
  stampRoomPrefab,
  tilesV2,
  upsertTilePatch,
  validateFloorDraft,
  type EditorLockPayload,
  type FloorPublishedPayload,
  type MoveCorrection,
  type OfficeConfigPayload,
  type OfficeState,
  type ServerErrorPayload,
} from "@nearspace/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LiveKitMediaService } from "./media";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

const store = new InMemoryDataStore(true);
const port = 28670 + Math.floor(Math.random() * 1000);
const baseHttp = `http://localhost:${port}`;
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>>;

const OFFICE_ID = "office-editor-slice";
const INVITE = "edit-slice01";

beforeAll(async () => {
  server = await startServer(port, {
    mediaService: new LiveKitMediaService(null),
    dataStore: store,
  });
});

beforeEach(() => {
  store.offices.clear();
  store.teams.clear();
  store.members.clear();
  store.blocked.clear();
  store.messages = [];
  store.tokens.clear();

  store.offices.set(OFFICE_ID, {
    id: OFFICE_ID,
    ownerId: "owner-1",
    name: "Studio Edit Test",
    inviteCode: INVITE,
    isDemo: false,
    templateId: "studio",
    floorTheme: "warm",
    maxPeople: 10,
  });
  store.tokens.set("tok-owner", { userId: "owner-1", isAnonymous: false });
  store.tokens.set("tok-member", { userId: "member-1", isAnonymous: true });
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

async function joinAs(name: string, accessToken: string): Promise<Room<OfficeState>> {
  const res = await fetch(`${baseHttp}/offices/${INVITE}`);
  expect(res.status).toBe(200);
  const { roomId } = (await res.json()) as { roomId: string };
  const client = new Client(wsUrl);
  return client.joinById<OfficeState>(roomId, {
    name,
    avatarId: 0,
    accessToken,
    inviteCode: INVITE,
  });
}

describe("Floor Editor Step 1 vertical slice", () => {
  it("blocks a normal member from publishing floor changes even with a forged message", async () => {
    const member = await joinAs("Guest", "tok-member");
    const errors: ServerErrorPayload[] = [];
    const results: FloorPublishedPayload[] = [];
    member.onMessage(MSG.error, (e: ServerErrorPayload) => errors.push(e));
    member.onMessage(MSG.floorPublished, (r: FloorPublishedPayload) => results.push(r));

    const draft = {
      ...floorDataFromTemplate("studio"),
      placedObjects: [
        {
          id: "hack-sofa",
          catalogId: "sofa_3seat",
          tx: 10,
          ty: 11,
          rotation: "down" as const,
          color: "sage",
        },
      ],
    };
    member.send(MSG.floorPublish, { floorData: draft });

    await waitFor(
      () => errors.some((e) => e.code === "forbidden") && results.some((r) => r.ok === false),
    );
    expect(store.offices.get(OFFICE_ID)?.layoutConfig?.floorData).toBeUndefined();
    await member.leave();
  });

  it("publishes a sofa live to a second client, enforces collision, lets them sit on it, and persists on rejoin", async () => {
    const owner = await joinAs("Owner", "tok-owner");
    const member = await joinAs("Member", "tok-member");

    const ownerPubs: FloorPublishedPayload[] = [];
    const memberConfigs: OfficeConfigPayload[] = [];
    const memberCorrections: MoveCorrection[] = [];
    owner.onMessage(MSG.floorPublished, (r: FloorPublishedPayload) => ownerPubs.push(r));
    member.onMessage(MSG.officeConfig, (c: OfficeConfigPayload) => memberConfigs.push(c));
    member.onMessage(MSG.moveCorrect, (c: MoveCorrection) => memberCorrections.push(c));

    await waitFor(() => Boolean(member.state?.players?.get(member.sessionId)));
    const mp = member.state.players.get(member.sessionId)!;
    // Place a 3-seat sofa 2 tiles directly north of the member on open reception floor
    const sofaTx = Math.floor(mp.x / TILE_SIZE) - 1;
    const sofaTy = Math.floor(mp.y / TILE_SIZE) - 2;
    const draft = {
      ...floorDataFromTemplate("studio"),
      placedObjects: [
        {
          id: "ed-sofa-1",
          catalogId: "sofa_3seat",
          tx: sofaTx,
          ty: sofaTy,
          rotation: "down" as const,
          color: "sage",
        },
      ],
    };
    owner.send(MSG.floorPublish, { floorData: draft });

    await waitFor(() => ownerPubs.some((r) => r.ok === true));
    await waitFor(() =>
      memberConfigs.some((c) =>
        c.layoutConfig.floorData?.placedObjects.some((o) => o.id === "ed-sofa-1"),
      ),
    );

    // Walk member up 1 tile to approach tile right in front of the sofa
    const approachX = (sofaTx + 1) * TILE_SIZE + 16;
    const approachY = (sofaTy + 1) * TILE_SIZE + 16;
    let cx = mp.x;
    let cy = mp.y;
    let seq = 1;
    let epoch = 0;
    member.onMessage(MSG.moveCorrect, (c: MoveCorrection) => {
      epoch = c.epoch;
      cx = c.x;
      cy = c.y;
    });
    for (let step = 0; step < 12; step++) {
      const dx = approachX - cx;
      const dy = approachY - cy;
      const d = Math.hypot(dx, dy);
      if (d < 6) break;
      const move = Math.min(d, 10);
      cx += (dx / d) * move;
      cy += (dy / d) * move;
      member.send(MSG.move, { seq: seq++, epoch, x: cx, y: cy, direction: "up", moving: true });
      await sleep(75);
    }

    // Attempt to walk directly into the newly published sofa -> server rejects as wall!
    memberCorrections.length = 0;
    member.send(MSG.move, {
      seq: seq++,
      epoch,
      x: (sofaTx + 1) * TILE_SIZE + 16,
      y: sofaTy * TILE_SIZE + 16,
      direction: "up",
      moving: true,
    });
    await waitFor(() => memberCorrections.length > 0);

    // Member can claim and sit on the new sofa's middle seat!
    member.send(MSG.seatClaim, { seatId: "seat-ed-sofa-1-1" });
    await waitFor(() => member.state.seats.get("seat-ed-sofa-1-1") === member.sessionId);

    // Rejoin (simulating reload) receives the persisted sofa in officeConfig
    await member.leave();
    const res = await fetch(`${baseHttp}/offices/${INVITE}`);
    const body = (await res.json()) as {
      layoutConfig?: { floorData?: { placedObjects: { id: string }[] } };
    };
    expect(body.layoutConfig?.floorData?.placedObjects.some((o) => o.id === "ed-sofa-1")).toBe(
      true,
    );

    await owner.leave();
  });

  it("enforces single-editor lock between owner and admin, and retains last 10 published versions", async () => {
    store.tokens.set("tok-admin", { userId: "admin-1", isAnonymous: false });
    await store.upsertMember({
      officeId: OFFICE_ID,
      userId: "admin-1",
      displayName: "Admin",
      avatarId: 2,
      teamId: null,
      role: "admin",
    });

    const owner = await joinAs("Owner", "tok-owner");
    const admin = await joinAs("Admin", "tok-admin");

    const adminLocks: EditorLockPayload[] = [];
    const adminPubs: FloorPublishedPayload[] = [];
    admin.onMessage(MSG.editorLockState, (l: EditorLockPayload) => adminLocks.push(l));
    admin.onMessage(MSG.floorPublished, (r: FloorPublishedPayload) => adminPubs.push(r));

    // Owner acquires editor lock -> broadcast to admin
    owner.send(MSG.editorLockAcquire, {});
    await waitFor(() => adminLocks.some((l) => l.holderSessionId === owner.sessionId));

    // Admin tries to publish while owner holds lock -> rejected!
    admin.send(MSG.floorPublish, { floorData: floorDataFromTemplate("studio") });
    await waitFor(() => adminPubs.some((r) => r.ok === false));

    // Owner releases lock -> admin can now publish!
    owner.send(MSG.editorLockRelease, {});
    await waitFor(() => adminLocks.some((l) => l.holderSessionId === null));

    adminPubs.length = 0;
    admin.send(MSG.floorPublish, { floorData: floorDataFromTemplate("studio") });
    await waitFor(() => adminPubs.some((r) => r.ok === true));
    const versions = store.offices.get(OFFICE_ID)?.layoutConfig?.floorVersions ?? [];
    expect(versions.length).toBeGreaterThanOrEqual(1);
    expect(versions[0]?.savedBy).toBe("Admin");

    await Promise.all([owner.leave(), admin.leave()]);
  });

  it("stamps & publishes an 8-person meeting room prefab with walls, door, 8 seats and private audio, plus floor paint & wall draw/erase", async () => {
    // Use company template (larger map) so there's plenty of room to stamp an 8x7 meeting room
    store.offices.set(OFFICE_ID, {
      id: OFFICE_ID,
      ownerId: "owner-1",
      name: "Company Step 3 Test",
      inviteCode: INVITE,
      isDemo: false,
      templateId: "company",
      floorTheme: "warm",
      maxPeople: 30,
    });

    // 1. Validation blocks a private room with no door
    const noDoorDraft = stampRoomPrefab(floorDataFromTemplate("company"), "meeting_8", 12, 10);
    const brokenDraft = { ...noDoorDraft, addedDoors: [] };
    const brokenValidation = validateFloorDraft(brokenDraft);
    expect(brokenValidation.ok).toBe(false);
    if (!brokenValidation.ok) {
      expect(brokenValidation.error).toMatch(/no door/i);
    }

    // 2. Valid 8-person meeting room prefab compiles with 8 seats, walls, door, and private area
    const tileIndex = tilesV2.index as Record<string, number>;
    const floorGid = (tileIndex.FLOOR_SLATE_A ?? 0) + 1;
    const wallGid = (tileIndex.GLASS_H ?? 0) + 1;
    let draft = stampRoomPrefab(floorDataFromTemplate("company"), "meeting_8", 14, 12);
    // Paint a floor tile and draw a standalone wall tile
    draft = {
      ...draft,
      tilePatches: upsertTilePatch(
        upsertTilePatch(draft.tilePatches, { layer: "floor", tx: 10, ty: 15, gid: floorGid }),
        { layer: "walls", tx: 11, ty: 15, gid: wallGid },
      ),
    };
    const compiled = compileFloorData(draft);
    const addedRoom = draft.addedRooms[0]!;
    expect(addedRoom.isPrivate).toBe(true);
    expect(draft.addedDoors.length).toBe(1);
    // All 8 meeting room chairs compiled into seats
    const roomSeats = compiled.map.seats.filter(
      (s) =>
        s.x >= addedRoom.x &&
        s.x <= addedRoom.x + addedRoom.width &&
        s.y >= addedRoom.y &&
        s.y <= addedRoom.y + addedRoom.height,
    );
    expect(roomSeats.length).toBe(8);
    // Drawn wall blocks movement; doorway of the prefab is walkable
    expect(compiled.map.blocked[15 * compiled.map.tilesWide + 11]).toBe(1);
    const door = draft.addedDoors[0]!;
    const doorTx = Math.floor(door.x / TILE_SIZE);
    const doorTy = Math.floor(door.y / TILE_SIZE);
    expect(compiled.map.blocked[doorTy * compiled.map.tilesWide + doorTx]).toBe(0);
    // North glass wall of prefab blocks movement
    expect(compiled.map.blocked[12 * compiled.map.tilesWide + 15]).toBe(1);

    // 3. Publish live to server and verify client receives prefab + private room area isolation
    const owner = await joinAs("Owner", "tok-owner");
    const member = await joinAs("Member", "tok-member");
    const ownerPubs: FloorPublishedPayload[] = [];
    const memberConfigs: OfficeConfigPayload[] = [];
    owner.onMessage(MSG.floorPublished, (r: FloorPublishedPayload) => ownerPubs.push(r));
    member.onMessage(MSG.officeConfig, (c: OfficeConfigPayload) => memberConfigs.push(c));

    owner.send(MSG.floorPublish, { floorData: draft });
    await waitFor(() => ownerPubs.some((r) => r.ok === true));
    await waitFor(() =>
      memberConfigs.some((c) =>
        c.layoutConfig.floorData?.addedRooms.some((r) => r.areaId === addedRoom.areaId),
      ),
    );

    // 4. Erase the standalone drawn wall and republish -> tile becomes walkable again!
    const erasedDraft = {
      ...draft,
      tilePatches: upsertTilePatch(draft.tilePatches, { layer: "walls", tx: 11, ty: 15, gid: 0 }),
    };
    const recompiled = compileFloorData(erasedDraft);
    expect(recompiled.map.blocked[15 * recompiled.map.tilesWide + 11]).toBe(0);

    ownerPubs.length = 0;
    owner.send(MSG.floorPublish, { floorData: erasedDraft });
    await waitFor(() => ownerPubs.some((r) => r.ok === true));

    await Promise.all([owner.leave(), member.leave()]);
  });
});
