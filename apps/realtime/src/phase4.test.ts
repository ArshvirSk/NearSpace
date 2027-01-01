import { Client, type Room } from "@colyseus/sdk";
import {
  CHAT_HISTORY_ON_JOIN,
  CHAT_RATE_MAX,
  MSG,
  OfficeState,
  type ChatHistoryPayload,
  type ChatRecord,
  type RemovedPayload,
  type ServerErrorPayload,
} from "@nearspace/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MediaService, RemoveParticipantInput, SetScreenShareInput } from "./media";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

class SpyMedia implements MediaService {
  removed: RemoveParticipantInput[] = [];
  shareUpdates: SetScreenShareInput[] = [];
  reset() {
    this.removed = [];
    this.shareUpdates = [];
  }
  isConfigured() {
    return true;
  }
  async issueToken(input: { officeId: string; areaId: string; identity: string; name: string }) {
    return {
      url: "wss://fake.local",
      token: `tok_${input.identity}`,
      roomName: `ns_${input.officeId}_${input.areaId}`,
      areaId: input.areaId,
      identity: input.identity,
      expiresAt: Date.now() + 120_000,
    };
  }
  async removeParticipant(input: RemoveParticipantInput) {
    this.removed.push(input);
  }
  async setScreenShareAllowed(input: SetScreenShareInput) {
    this.shareUpdates.push(input);
  }
}

const store = new InMemoryDataStore(true);
const spyMedia = new SpyMedia();
const port = 26670 + Math.floor(Math.random() * 1000);
const baseHttp = `http://localhost:${port}`;
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>>;

const OFFICE_ID = "office-1";
const INVITE = "team-abc123";

beforeAll(async () => {
  server = await startServer(port, { mediaService: spyMedia, dataStore: store });
});
beforeEach(() => {
  spyMedia.reset();
  store.offices.clear();
  store.blocked.clear();
  store.messages = [];
  store.tokens.clear();

  store.offices.set(OFFICE_ID, {
    id: OFFICE_ID,
    ownerId: "owner-1",
    name: "Acme HQ",
    inviteCode: INVITE,
    isDemo: false,
    templateId: "company",
    floorTheme: "warm",
    maxPeople: 30,
  });
  store.tokens.set("tok-owner", { userId: "owner-1", isAnonymous: false });
  store.tokens.set("tok-guest", { userId: "guest-1", isAnonymous: true });
  store.tokens.set("tok-guest2", { userId: "guest-2", isAnonymous: true });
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

async function resolveRoomId(inviteCode = INVITE) {
  const res = await fetch(`${baseHttp}/offices/${inviteCode}`);
  expect(res.status).toBe(200);
  return (await res.json()) as {
    officeId: string;
    roomId: string;
    name: string;
    isDemo: boolean;
    authRequired: boolean;
  };
}

async function joinOffice(
  roomId: string,
  opts: { name: string; avatarId?: number; accessToken?: string; inviteCode?: string },
): Promise<Room<OfficeState>> {
  const room = await new Client(wsUrl).joinById<OfficeState>(
    roomId,
    {
      name: opts.name,
      avatarId: opts.avatarId ?? 0,
      accessToken: opts.accessToken,
      inviteCode: opts.inviteCode ?? INVITE,
    },
    OfficeState,
  );
  await waitFor(() => room.state.players.has(room.sessionId));
  return room;
}

describe("Phase 4 auth, chat, status and owner controls", () => {
  it("resolves valid invite codes and rejects invalid/unknown ones", async () => {
    const ok = await resolveRoomId(INVITE);
    expect(ok.officeId).toBe(OFFICE_ID);
    expect(ok.name).toBe("Acme HQ");
    expect(ok.authRequired).toBe(true);

    const missing = await fetch(`${baseHttp}/offices/unknown999`);
    expect(missing.status).toBe(404);

    const bad = await fetch(`${baseHttp}/offices/bad!`);
    expect(bad.status).toBe(400);
  });

  it("enforces Supabase token, invite code and block list on join", async () => {
    const { roomId } = await resolveRoomId();

    // Missing token
    await expect(joinOffice(roomId, { name: "NoTok" })).rejects.toBeTruthy();
    // Invalid token
    await expect(joinOffice(roomId, { name: "BadTok", accessToken: "nope" })).rejects.toBeTruthy();
    // Wrong / reset invite code
    await expect(
      joinOffice(roomId, { name: "OldLink", accessToken: "tok-guest", inviteCode: "old-code" }),
    ).rejects.toBeTruthy();
    // Blocked user
    store.blocked.add(`${OFFICE_ID}:guest-1`);
    await expect(
      joinOffice(roomId, { name: "Blocked", accessToken: "tok-guest" }),
    ).rejects.toBeTruthy();
  });

  it("marks owner and guest roles accurately and syncs status changes", async () => {
    const { roomId } = await resolveRoomId();
    const owner = await joinOffice(roomId, { name: "Owner", accessToken: "tok-owner" });
    const guest = await joinOffice(roomId, { name: "Guest", accessToken: "tok-guest" });
    try {
      expect(owner.state.players.get(owner.sessionId)?.isOwner).toBe(true);
      expect(guest.state.players.get(guest.sessionId)?.isOwner).toBe(false);

      guest.send(MSG.status, { status: "busy" });
      await waitFor(() => owner.state.players.get(guest.sessionId)?.status === "busy");
    } finally {
      await owner.leave();
      await guest.leave();
    }
  });

  it("persists chat, sends last 50 messages on join, isolates area chat and rate limits", async () => {
    // Seed 60 office messages so only the latest 50 are returned on join.
    for (let i = 1; i <= 60; i++) {
      await store.insertMessage({
        officeId: OFFICE_ID,
        areaId: "office",
        userId: "owner-1",
        displayName: "Owner",
        body: `msg ${i}`,
      });
    }

    const { roomId } = await resolveRoomId();
    const historyPromise: ChatHistoryPayload[] = [];
    const owner = await new Client(wsUrl).joinById<OfficeState>(
      roomId,
      { name: "Owner", avatarId: 0, accessToken: "tok-owner", inviteCode: INVITE },
      OfficeState,
    );
    owner.onMessage(MSG.chatHistory, (h: ChatHistoryPayload) => historyPromise.push(h));
    await waitFor(() => historyPromise.some((h) => h.scope === "office"));
    const officeHist = historyPromise.find((h) => h.scope === "office")!;
    expect(officeHist.messages).toHaveLength(CHAT_HISTORY_ON_JOIN);
    expect(officeHist.messages[0]?.body).toBe("msg 11");
    expect(officeHist.messages[49]?.body).toBe("msg 60");

    const guest = await joinOffice(roomId, { name: "Guest", accessToken: "tok-guest" });
    try {
      const ownerGot: ChatRecord[] = [];
      const guestGot: ChatRecord[] = [];
      const guestErrors: ServerErrorPayload[] = [];
      owner.onMessage(MSG.chatNew, (m: ChatRecord) => ownerGot.push(m));
      guest.onMessage(MSG.chatNew, (m: ChatRecord) => guestGot.push(m));
      guest.onMessage(MSG.error, (e: ServerErrorPayload) => guestErrors.push(e));

      guest.send(MSG.chat, { scope: "office", body: "Hello everyone" });
      await waitFor(
        () =>
          ownerGot.some((m) => m.body === "Hello everyone") &&
          guestGot.some((m) => m.body === "Hello everyone"),
      );

      // Walk owner into room-a; area chat sent inside room-a must NOT reach guest on open floor.
      let cur = {
        x: owner.state.players.get(owner.sessionId)!.x,
        y: owner.state.players.get(owner.sessionId)!.y,
      };
      let seq = 0;
      const walkTo = async (tx: number, ty: number) => {
        while (Math.hypot(tx - cur.x, ty - cur.y) > 0.5) {
          const d = Math.hypot(tx - cur.x, ty - cur.y);
          const step = Math.min(9, d);
          cur = { x: cur.x + ((tx - cur.x) / d) * step, y: cur.y + ((ty - cur.y) / d) * step };
          owner.send(MSG.move, {
            seq: seq++,
            epoch: 0,
            x: cur.x,
            y: cur.y,
            direction: "up",
            moving: true,
          });
          await sleep(66);
        }
      };
      await walkTo(cur.x, 12.5 * 32);
      await walkTo(32.5 * 32, 12.5 * 32);
      await walkTo(32.5 * 32, 7.5 * 32);
      await waitFor(() => owner.state.players.get(owner.sessionId)?.areaId === "room-a");

      owner.send(MSG.chat, { scope: "area", body: "Secret room note" });
      await waitFor(() => ownerGot.some((m) => m.body === "Secret room note"));
      await sleep(150);
      expect(guestGot.some((m) => m.body === "Secret room note")).toBe(false);

      // Rate limit: send CHAT_RATE_MAX more rapid messages (total > max in window).
      for (let i = 0; i < CHAT_RATE_MAX + 1; i++) {
        guest.send(MSG.chat, { scope: "office", body: `spam ${i}` });
      }
      await waitFor(() => guestErrors.some((e) => e.scope === "chat" && e.code === "rate_limited"));
    } finally {
      await owner.leave();
      await guest.leave();
    }
  }, 25000);

  it("allows only the owner to remove a person, blocks them and evicts their media", async () => {
    const { roomId } = await resolveRoomId();
    const owner = await joinOffice(roomId, { name: "Owner", accessToken: "tok-owner" });
    const g1 = await joinOffice(roomId, { name: "G1", accessToken: "tok-guest" });
    const g2 = await joinOffice(roomId, { name: "G2", accessToken: "tok-guest2" });

    try {
      // Guest trying to remove owner must fail with forbidden.
      let g1Err: ServerErrorPayload | undefined;
      g1.onMessage(MSG.error, (e: ServerErrorPayload) => {
        g1Err = e;
      });
      g1.send(MSG.ownerRemove, { sessionId: owner.sessionId });
      await waitFor(() => g1Err?.code === "forbidden");
      expect(owner.state.players.has(owner.sessionId)).toBe(true);

      // Owner removes g2.
      let g2Removed: RemovedPayload | undefined;
      g2.onMessage(MSG.removed, (p: RemovedPayload) => {
        g2Removed = p;
      });
      owner.send(MSG.ownerRemove, { sessionId: g2.sessionId });
      await waitFor(() => g2Removed !== undefined);
      expect(store.blocked.has(`${OFFICE_ID}:guest-2`)).toBe(true);
      await waitFor(() => spyMedia.removed.some((r) => r.identity === "guest-2"));

      // Removed user cannot rejoin with the same identity.
      await expect(
        joinOffice(roomId, { name: "G2Back", accessToken: "tok-guest2" }),
      ).rejects.toBeTruthy();
    } finally {
      await owner.leave().catch(() => {});
      await g1.leave().catch(() => {});
      await g2.leave().catch(() => {});
    }
  });
});
