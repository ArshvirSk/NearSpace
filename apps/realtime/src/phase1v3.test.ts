import { Client } from "@colyseus/sdk";
import {
  MSG,
  OfficeState,
  TEMPLATE_DEFINITIONS,
  livekitRoomName,
  type KnockIncomingPayload,
  type KnockResultPayload,
  type MediaTokenPayload,
  type MoveCorrection,
  type ServerErrorPayload,
} from "@nearspace/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { IssueTokenInput, MediaService, RemoveParticipantInput } from "./media";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

class FakeMediaService implements MediaService {
  issued: IssueTokenInput[] = [];
  removed: RemoveParticipantInput[] = [];

  reset() {
    this.issued = [];
    this.removed = [];
  }

  isConfigured() {
    return true;
  }

  async issueToken(input: IssueTokenInput): Promise<MediaTokenPayload> {
    this.issued.push(input);
    return {
      url: "wss://fake.livekit.local",
      token: `tok_${input.areaId}_${input.identity}`,
      roomName: livekitRoomName(input.officeId, input.areaId),
      areaId: input.areaId,
      identity: input.identity,
      expiresAt: Date.now() + 120_000,
      canPublish: input.canPublish !== false,
    };
  }

  async removeParticipant(input: RemoveParticipantInput): Promise<void> {
    this.removed.push(input);
  }

  async setScreenShareAllowed(): Promise<void> {}
  async setPublishPermissions(): Promise<void> {}
}

const store = new InMemoryDataStore(true);
const media = new FakeMediaService();
const port = 31800 + Math.floor(Math.random() * 500);
const baseHttp = `http://localhost:${port}`;
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>> | undefined;

const OFFICE_ID = "office-phase1-v3";
const INVITE = "phase1-v3-knock";

beforeAll(async () => {
  server = await startServer(port, { dataStore: store, mediaService: media });
}, 30_000);

beforeEach(() => {
  media.reset();
  store.offices.clear();
  store.teams.clear();
  store.members.clear();
  store.blocked.clear();
  store.tokens.clear();

  store.offices.set(OFFICE_ID, {
    id: OFFICE_ID,
    ownerId: "owner-1",
    name: "Knock Test Campus",
    inviteCode: INVITE,
    isDemo: false,
    templateId: "campus",
    floorTheme: "warm",
    maxPeople: 40,
    layoutConfig: {
      slots: {
        "team-1": {
          slotId: "team-1",
          teamId: "t-sec",
          isClosed: true,
          accessMode: "team_only",
        },
      },
    },
  });
  store.teams.set("t-sec", {
    id: "t-sec",
    officeId: OFFICE_ID,
    name: "Security",
    slug: "security",
    color: "#2f6fed",
    isClosed: true,
    accessMode: "team_only",
    inviteToken: "sec_token_12345678",
  });

  store.tokens.set("tok-insider", { userId: "insider-1", isAnonymous: true });
  store.tokens.set("tok-visitor", { userId: "visitor-1", isAnonymous: true });
  store.tokens.set("tok-bystander", { userId: "bystander-1", isAnonymous: true });
});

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

describe("v3 Phase 1: closed room Knock / Admit / Decline flow", () => {
  it("handles empty room, decline, unauthorized respond, and admit allowing entry + media token", async () => {
    const res = await fetch(`${baseHttp}/offices/${INVITE}`);
    expect(res.status).toBe(200);
    const meta = (await res.json()) as { roomId: string };

    const visitor = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      {
        name: "Visitor",
        avatarId: 1,
        accessToken: "tok-visitor",
        inviteCode: INVITE,
      },
      OfficeState,
    );
    const visitorResults: KnockResultPayload[] = [];
    visitor.onMessage(MSG.knockResult, (r: KnockResultPayload) => visitorResults.push(r));

    // 1. Knocking when nobody is inside returns "empty".
    visitor.send(MSG.knockRequest, { slotId: "team-1" });
    await waitFor(() => visitorResults.length === 1);
    expect(visitorResults[0]!.status).toBe("empty");

    // 2. Insider enters closed team-1; bystander stays on open floor.
    const insider = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      {
        name: "Insider",
        avatarId: 2,
        accessToken: "tok-insider",
        inviteCode: INVITE,
        teamId: "t-sec",
        teamInviteToken: "sec_token_12345678",
      },
      OfficeState,
    );
    const bystander = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      {
        name: "Bystander",
        avatarId: 3,
        accessToken: "tok-bystander",
        inviteCode: INVITE,
      },
      OfficeState,
    );

    const incoming: KnockIncomingPayload[] = [];
    insider.onMessage(MSG.knockIncoming, (k: KnockIncomingPayload) => incoming.push(k));
    const bystanderErrors: ServerErrorPayload[] = [];
    bystander.onMessage(MSG.error, (e: ServerErrorPayload) => bystanderErrors.push(e));

    // 3. Visitor knocks -> pending + insider gets knock:incoming.
    visitor.send(MSG.knockRequest, { slotId: "team-1" });
    await waitFor(() => incoming.length === 1);
    expect(incoming[0]!.fromName).toBe("Visitor");
    expect(incoming[0]!.slotId).toBe("team-1");

    // Bystander outside team-1 cannot admit or decline.
    bystander.send(MSG.knockRespond, { knockId: incoming[0]!.knockId, admit: true });
    await waitFor(() => bystanderErrors.some((e) => e.code === "forbidden"));

    // Insider declines -> visitor receives "declined".
    insider.send(MSG.knockRespond, { knockId: incoming[0]!.knockId, admit: false });
    await waitFor(() => visitorResults.some((r) => r.status === "declined"));

    // Visitor still cannot enter team-1.
    const team1 = TEMPLATE_DEFINITIONS.campus.slots.find((s) => s.id === "team-1")!;
    const fixes: MoveCorrection[] = [];
    visitor.onMessage(MSG.moveCorrect, (f: MoveCorrection) => fixes.push(f));
    visitor.send(MSG.move, {
      seq: 1,
      epoch: 0,
      x: team1.spawnX,
      y: team1.spawnY,
      direction: "left",
      moving: true,
    });
    await waitFor(() => fixes.length >= 1);

    // 4. Visitor knocks again -> insider admits -> visitor receives "admitted".
    visitor.send(MSG.knockRequest, { slotId: "team-1" });
    await waitFor(() => incoming.length === 2);
    insider.send(MSG.knockRespond, { knockId: incoming[1]!.knockId, admit: true });
    await waitFor(() => visitorResults.some((r) => r.status === "admitted"));

    // Now that visitor holds an admission pass for team-1, knocking again immediately returns
    // "admitted" ("already have access") without sending another knock:incoming to the insider.
    visitor.send(MSG.knockRequest, { slotId: "team-1" });
    await waitFor(
      () =>
        visitorResults.filter(
          (r) =>
            r.slotId === "team-1" &&
            r.status === "admitted" &&
            r.message.includes("already have access"),
        ).length === 1,
    );
    expect(incoming.length).toBe(2);

    await visitor.leave(true);
    await insider.leave(true);
    await bystander.leave(true);
  });
});
