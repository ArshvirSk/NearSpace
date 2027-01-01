import { Client, type Room } from "@colyseus/sdk";
import {
  MAX_PEOPLE_PER_OFFICE,
  MEDIA_TOKEN_RATE_MAX,
  MSG,
  OfficeState,
  livekitRoomName,
  officeMap,
  type MediaTokenPayload,
  type MoveCorrection,
  type ServerErrorPayload,
  type ShareDeniedPayload,
  type ShareGrantedPayload,
} from "@nearspace/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  MediaServiceError,
  type MediaService,
  type RemoveParticipantInput,
  type SetScreenShareInput,
} from "./media";
import { MAIN_OFFICE_ID, startServer } from "./server";
import { InMemoryDataStore } from "./store";

class FakeMediaService implements MediaService {
  configured = true;
  failCode: "media_unavailable" | "quota_exceeded" | null = null;
  failShare = false;
  issued: Array<{
    officeId: string;
    areaId: string;
    identity: string;
    name: string;
    allowScreenShare?: boolean;
  }> = [];
  removed: RemoveParticipantInput[] = [];
  shareUpdates: SetScreenShareInput[] = [];

  reset() {
    this.configured = true;
    this.failCode = null;
    this.failShare = false;
    this.issued = [];
    this.removed = [];
    this.shareUpdates = [];
  }

  isConfigured() {
    return this.configured;
  }

  async issueToken(input: {
    officeId: string;
    areaId: string;
    identity: string;
    name: string;
    allowScreenShare?: boolean;
  }): Promise<MediaTokenPayload> {
    if (!this.configured) {
      throw new MediaServiceError("media_unavailable", "Not configured");
    }
    if (this.failCode) {
      throw new MediaServiceError(this.failCode, `Simulated ${this.failCode}`);
    }
    this.issued.push(input);
    return {
      url: "wss://fake.livekit.local",
      token: `tok_${input.areaId}_${input.identity}`,
      roomName: livekitRoomName(input.officeId, input.areaId),
      areaId: input.areaId,
      identity: input.identity,
      expiresAt: Date.now() + 120_000,
    };
  }

  async removeParticipant(input: RemoveParticipantInput) {
    this.removed.push(input);
  }

  async setScreenShareAllowed(input: SetScreenShareInput) {
    if (this.failShare && input.allowed) {
      throw new MediaServiceError("media_unavailable", "Simulated share failure");
    }
    this.shareUpdates.push(input);
  }
}

const fakeMedia = new FakeMediaService();
const port = 25670 + Math.floor(Math.random() * 1000);
let server: Awaited<ReturnType<typeof startServer>>;
const url = `ws://localhost:${port}`;

beforeAll(async () => {
  server = await startServer(port, {
    mediaService: fakeMedia,
    dataStore: new InMemoryDataStore(false),
  });
});
beforeEach(() => {
  fakeMedia.reset();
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

  it("issues a media token for the server's area and ignores client-supplied areaId", async () => {
    const a = await join("MediaUser");
    let token: MediaTokenPayload | undefined;
    a.room.onMessage(MSG.mediaToken, (p: MediaTokenPayload) => {
      token = p;
    });
    a.room.send(MSG.mediaToken, { areaId: "room-a" });
    await waitFor(() => token !== undefined);
    expect(token?.areaId).toBe("open");
    expect(token?.roomName).toBe(livekitRoomName(MAIN_OFFICE_ID, "open"));
    expect(fakeMedia.issued[0]?.areaId).toBe("open");

    await a.room.leave();
    await waitFor(() => fakeMedia.removed.length > 0);
    expect(fakeMedia.removed[0]).toEqual({
      officeId: MAIN_OFFICE_ID,
      areaId: "open",
      identity: a.room.sessionId,
    });
  });

  it("rate limits rapid media token requests", async () => {
    const a = await join("Spammer");
    const tokens: MediaTokenPayload[] = [];
    const errors: ServerErrorPayload[] = [];
    a.room.onMessage(MSG.mediaToken, (p: MediaTokenPayload) => tokens.push(p));
    a.room.onMessage(MSG.error, (e: ServerErrorPayload) => errors.push(e));
    for (let i = 0; i < MEDIA_TOKEN_RATE_MAX + 2; i++) {
      a.room.send(MSG.mediaToken, {});
    }
    await waitFor(() => errors.length >= 2);
    expect(tokens).toHaveLength(MEDIA_TOKEN_RATE_MAX);
    expect(errors[0]?.code).toBe("rate_limited");
    await a.room.leave();
  });

  it("returns media_unavailable without breaking movement when LiveKit fails", async () => {
    fakeMedia.failCode = "quota_exceeded";
    const a = await join("Degraded");
    let err: ServerErrorPayload | undefined;
    a.room.onMessage(MSG.error, (e: ServerErrorPayload) => {
      err = e;
    });
    a.room.send(MSG.mediaToken, {});
    await waitFor(() => err !== undefined);
    expect(err?.code).toBe("quota_exceeded");
    expect(err?.scope).toBe("media");

    // Movement still works normally.
    const start = a.pos();
    await a.walk(start.x, start.y - 36);
    expect(a.corrections).toHaveLength(0);
    expect(a.pos().y).toBeCloseTo(start.y - 36, 0);
    await a.room.leave();
  });

  it("evicts a participant from the open-floor LiveKit room when entering a private room", async () => {
    const a = await join("Mover");
    let token: MediaTokenPayload | undefined;
    a.room.onMessage(MSG.mediaToken, (p: MediaTokenPayload) => {
      token = p;
    });
    a.room.send(MSG.mediaToken, {});
    await waitFor(() => token?.areaId === "open");

    // Walk up into the main east-west corridor (row 12), right to room-a doorway (col 32, row 9), then inside.
    await a.walk(a.pos().x, 12.5 * 32);
    await a.walk(32.5 * 32, 12.5 * 32);
    await a.walk(32.5 * 32, 7.5 * 32);
    await waitFor(() => a.room.state.players.get(a.room.sessionId)?.areaId === "room-a");
    await waitFor(() => fakeMedia.removed.some((r) => r.areaId === "open"));
    await a.room.leave();
  }, 20000);

  it("isolates private rooms: an outsider cannot get a token for room-a or room-b", async () => {
    const inside = await join("Insider");
    const outside = await join("Outsider");

    // Walk insider into room-a via the main corridor (row 12).
    await inside.walk(inside.pos().x, 12.5 * 32);
    await inside.walk(32.5 * 32, 12.5 * 32);
    await inside.walk(32.5 * 32, 7.5 * 32);
    await waitFor(() => inside.room.state.players.get(inside.room.sessionId)?.areaId === "room-a");

    let insiderTok: MediaTokenPayload | undefined;
    let outsiderTok: MediaTokenPayload | undefined;
    inside.room.onMessage(MSG.mediaToken, (p: MediaTokenPayload) => {
      insiderTok = p;
    });
    outside.room.onMessage(MSG.mediaToken, (p: MediaTokenPayload) => {
      outsiderTok = p;
    });

    inside.room.send(MSG.mediaToken, {});
    // Modified client tries to request room-a directly.
    outside.room.send(MSG.mediaToken, {
      areaId: "room-a",
      room: livekitRoomName(MAIN_OFFICE_ID, "room-a"),
    });
    await waitFor(() => insiderTok !== undefined && outsiderTok !== undefined);

    expect(insiderTok?.roomName).toBe(livekitRoomName(MAIN_OFFICE_ID, "room-a"));
    expect(outsiderTok?.roomName).toBe(livekitRoomName(MAIN_OFFICE_ID, "open"));
    expect(outsiderTok?.roomName).not.toBe(insiderTok?.roomName);

    // Insider walks back out to open floor: evicted from room-a.
    await inside.walk(32.5 * 32, 10.5 * 32);
    await waitFor(() => inside.room.state.players.get(inside.room.sessionId)?.areaId === "open");
    await waitFor(() =>
      fakeMedia.removed.some((r) => r.areaId === "room-a" && r.identity === inside.room.sessionId),
    );

    await inside.room.leave();
    await outside.room.leave();
  }, 25000);

  it("allows only one screen share per area and releases the lock on stop or leave", async () => {
    const a = await join("SharerA");
    const b = await join("SharerB");
    try {
      let aGranted: ShareGrantedPayload | undefined;
      let bDenied: ShareDeniedPayload | undefined;
      let bGranted: ShareGrantedPayload | undefined;
      a.room.onMessage(MSG.shareGranted, (p: ShareGrantedPayload) => {
        aGranted = p;
      });
      b.room.onMessage(MSG.shareDenied, (p: ShareDeniedPayload) => {
        bDenied = p;
      });
      b.room.onMessage(MSG.shareGranted, (p: ShareGrantedPayload) => {
        bGranted = p;
      });

      a.room.send(MSG.shareRequest, {});
      await waitFor(() => aGranted !== undefined);
      expect(aGranted?.areaId).toBe("open");
      await waitFor(() => String(a.room.state.shares.get("open")) === a.room.sessionId);
      expect(fakeMedia.shareUpdates[0]).toEqual({
        officeId: MAIN_OFFICE_ID,
        areaId: "open",
        identity: a.room.sessionId,
        allowed: true,
      });

      // B in the same area is denied.
      b.room.send(MSG.shareRequest, {});
      await waitFor(() => bDenied !== undefined);
      expect(bDenied?.reason).toBe("area_busy");
      expect(bDenied?.holderName).toBe("SharerA");

      // Once A stops, B can claim the share.
      a.room.send(MSG.shareStop, {});
      await waitFor(() => !a.room.state.shares.has("open"));
      expect(
        fakeMedia.shareUpdates.some((u) => u.identity === a.room.sessionId && !u.allowed),
      ).toBe(true);

      b.room.send(MSG.shareRequest, {});
      await waitFor(() => bGranted !== undefined);
      await waitFor(() => String(a.room.state.shares.get("open")) === b.room.sessionId);

      // Leaving releases the share automatically.
      await b.room.leave();
      await waitFor(() => !a.room.state.shares.has("open"));
    } finally {
      await b.room.leave().catch(() => {});
      await a.room.leave().catch(() => {});
    }
  });

  it("releases the share lock if LiveKit rejects permission update", async () => {
    fakeMedia.failShare = true;
    const a = await join("FailShare");
    let denied: ShareDeniedPayload | undefined;
    a.room.onMessage(MSG.shareDenied, (p: ShareDeniedPayload) => {
      denied = p;
    });
    a.room.send(MSG.shareRequest, {});
    await waitFor(() => denied !== undefined);
    expect(denied?.reason).toBe("media_unavailable");
    expect(a.room.state.shares.has("open")).toBe(false);
    await a.room.leave();
  });
});
