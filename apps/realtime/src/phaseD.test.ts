import { Client } from "@colyseus/sdk";
import {
  MSG,
  OfficeState,
  TEMPLATE_DEFINITIONS,
  livekitRoomName,
  type MediaTokenPayload,
  type MoveCorrection,
  type ServerErrorPayload,
  type ShareDeniedPayload,
  type ShareGrantedPayload,
} from "@nearspace/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  IssueTokenInput,
  MediaService,
  RemoveParticipantInput,
  SetPublishPermissionsInput,
  SetScreenShareInput,
} from "./media";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

class FakeMediaService implements MediaService {
  issued: IssueTokenInput[] = [];
  removed: RemoveParticipantInput[] = [];
  shareUpdates: SetScreenShareInput[] = [];
  publishUpdates: SetPublishPermissionsInput[] = [];

  reset() {
    this.issued = [];
    this.removed = [];
    this.shareUpdates = [];
    this.publishUpdates = [];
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

  async setScreenShareAllowed(input: SetScreenShareInput): Promise<void> {
    this.shareUpdates.push(input);
  }

  async setPublishPermissions(input: SetPublishPermissionsInput): Promise<void> {
    this.publishUpdates.push(input);
  }
}

const store = new InMemoryDataStore(true);
const media = new FakeMediaService();
const port = 30670 + Math.floor(Math.random() * 1000);
const baseHttp = `http://localhost:${port}`;
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>>;

const OFFICE_ID = "office-phase-d";
const INVITE = "phase-d-campus";

beforeAll(async () => {
  server = await startServer(port, { dataStore: store, mediaService: media });
});
beforeEach(() => {
  media.reset();
  store.offices.clear();
  store.teams.clear();
  store.members.clear();
  store.blocked.clear();
  store.tokens.clear();

  // Campus office with a closed team-only team-1, a Focus Zone in team-4, and a Town Hall.
  store.offices.set(OFFICE_ID, {
    id: OFFICE_ID,
    ownerId: "owner-1",
    name: "Phase D Campus",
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
        "team-4": {
          slotId: "team-4",
          spaceType: "focus",
          teamId: "t-focus",
        },
        "town-hall": {
          slotId: "town-hall",
          spaceType: "town_hall",
          teamId: "t-hall",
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
    inviteToken: "sec_secret_token_99999",
  });
  store.teams.set("t-focus", {
    id: "t-focus",
    officeId: OFFICE_ID,
    name: "Deep Work",
    slug: "deep-work",
    color: "#409c62",
    isClosed: false,
    accessMode: "everyone",
    inviteToken: null,
  });
  store.teams.set("t-hall", {
    id: "t-hall",
    officeId: OFFICE_ID,
    name: "All Hands",
    slug: "all-hands",
    color: "#b45309",
    isClosed: false,
    accessMode: "everyone",
    inviteToken: null,
  });

  store.tokens.set("tok-owner", { userId: "owner-1", isAnonymous: false });
  store.tokens.set("tok-member", { userId: "member-1", isAnonymous: true });
  store.tokens.set("tok-outsider", { userId: "outsider-1", isAnonymous: true });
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

describe("Phase D: space types, closed areas, Focus Zone silence & Town Hall speakers", () => {
  it("isolates closed team areas, silences Focus Zones, and enforces Town Hall speaker-only LiveKit permissions", async () => {
    const res = await fetch(`${baseHttp}/offices/${INVITE}`);
    expect(res.status).toBe(200);
    const meta = (await res.json()) as { roomId: string };

    // 1. Member with valid secret token joins closed Security team -> spawns inside team-1 with isolated LiveKit areaId "team-1".
    const secMember = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      {
        name: "SecMember",
        avatarId: 0,
        accessToken: "tok-member",
        inviteCode: INVITE,
        teamId: "t-sec",
        teamInviteToken: "sec_secret_token_99999",
      },
      OfficeState,
    );
    const secTokens: MediaTokenPayload[] = [];
    secMember.onMessage(MSG.mediaToken, (t: MediaTokenPayload) => secTokens.push(t));
    secMember.send(MSG.mediaToken, {});
    await waitFor(() => secTokens.length === 1);
    expect(secTokens[0]!.areaId).toBe("team-1");
    expect(secTokens[0]!.canPublish).toBe(true);
    await secMember.leave(true);

    // 2. Focus Zone: joining directly into Focus Zone slot refuses media:token with code "focus_zone" and blocks screen share.
    const focusMember = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      {
        name: "DeepWorker",
        avatarId: 1,
        accessToken: "tok-member",
        inviteCode: INVITE,
        teamId: "t-focus",
      },
      OfficeState,
    );
    const focusErrors: ServerErrorPayload[] = [];
    const focusShareDenied: ShareDeniedPayload[] = [];
    focusMember.onMessage(MSG.error, (e: ServerErrorPayload) => focusErrors.push(e));
    focusMember.onMessage(MSG.shareDenied, (d: ShareDeniedPayload) => focusShareDenied.push(d));
    focusMember.send(MSG.mediaToken, {});
    focusMember.send(MSG.shareRequest, {});
    await waitFor(() => focusErrors.some((e) => e.code === "focus_zone"));
    await waitFor(() => focusShareDenied.some((d) => d.reason === "focus_zone"));
    await focusMember.leave(true);

    // 3. Town Hall: listener gets canPublish: false & cannot share; owner designates speaker -> live permission update + share allowed; demote revokes!
    const owner = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      {
        name: "Owner",
        avatarId: 2,
        accessToken: "tok-owner",
        inviteCode: INVITE,
        teamId: "t-hall",
      },
      OfficeState,
    );
    const listener = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      {
        name: "Listener",
        avatarId: 3,
        accessToken: "tok-outsider",
        inviteCode: INVITE,
        teamId: "t-hall",
      },
      OfficeState,
    );

    const listenerTokens: MediaTokenPayload[] = [];
    const listenerDenied: ShareDeniedPayload[] = [];
    const listenerGranted: ShareGrantedPayload[] = [];
    const listenerErrors: ServerErrorPayload[] = [];
    listener.onMessage(MSG.mediaToken, (t: MediaTokenPayload) => listenerTokens.push(t));
    listener.onMessage(MSG.shareDenied, (d: ShareDeniedPayload) => listenerDenied.push(d));
    listener.onMessage(MSG.shareGranted, (g: ShareGrantedPayload) => listenerGranted.push(g));
    listener.onMessage(MSG.error, (e: ServerErrorPayload) => listenerErrors.push(e));

    // Listener cannot self-promote to speaker.
    listener.send(MSG.ownerSpeakerSet, { sessionId: listener.sessionId, isSpeaker: true });
    await waitFor(() => listenerErrors.some((e) => e.code === "forbidden"));

    // Listener's LiveKit token has canPublish: false, and screen share is denied with not_speaker.
    listener.send(MSG.mediaToken, {});
    await waitFor(() => listenerTokens.length === 1);
    expect(listenerTokens[0]!.areaId).toBe("town-hall");
    expect(listenerTokens[0]!.canPublish).toBe(false);

    listener.send(MSG.shareRequest, {});
    await waitFor(() => listenerDenied.some((d) => d.reason === "not_speaker"));

    // Owner promotes listener to Speaker -> live LiveKit publish permission granted & screen share succeeds.
    owner.send(MSG.ownerSpeakerSet, { sessionId: listener.sessionId, isSpeaker: true });
    await waitFor(() =>
      media.publishUpdates.some((u) => u.identity === "outsider-1" && u.canPublish === true),
    );
    listener.send(MSG.shareRequest, {});
    await waitFor(() => listenerGranted.some((g) => g.areaId === "town-hall"));

    // Owner demotes speaker -> share lock released & LiveKit publish permission revoked.
    owner.send(MSG.ownerSpeakerSet, { sessionId: listener.sessionId, isSpeaker: false });
    await waitFor(() =>
      media.publishUpdates.some((u) => u.identity === "outsider-1" && u.canPublish === false),
    );
    await waitFor(() => !owner.state.shares.has("town-hall"));

    // 4. Outsider cannot physically walk into closed team-1 (server sends move:correct).
    const team1 = TEMPLATE_DEFINITIONS.campus.slots.find((s) => s.id === "team-1")!;
    const fixes: MoveCorrection[] = [];
    listener.onMessage(MSG.moveCorrect, (f: MoveCorrection) => fixes.push(f));
    listener.send(MSG.move, {
      seq: 1,
      epoch: 0,
      x: team1.spawnX,
      y: team1.spawnY,
      direction: "left",
      moving: true,
    });
    await waitFor(() => fixes.length > 0);

    await owner.leave(true);
    await listener.leave(true);
  });
});
