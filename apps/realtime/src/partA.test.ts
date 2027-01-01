import { Client } from "@colyseus/sdk";
import { MSG, OfficeState, livekitRoomName, type MediaTokenPayload } from "@nearspace/shared";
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
const port = 32700 + Math.floor(Math.random() * 400);
const baseHttp = `http://localhost:${port}`;
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>> | undefined;

beforeAll(async () => {
  server = await startServer(port, { dataStore: store, mediaService: media });
}, 30_000);

afterAll(async () => {
  if (server) await server.gracefullyShutdown(false);
});

beforeEach(() => {
  media.reset();
  store.offices.clear();
  store.teams.clear();
  store.members.clear();
  store.blocked.clear();
  store.messages = [];
  store.tokens.clear();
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

describe("v3.1 Part A: closed-area media isolation & demo chat pruning", () => {
  it("isolates closed team area LiveKit rooms so outsiders receive zero media from inside", async () => {
    const officeId = "office-part-a";
    const invite = "part-a-closed";
    store.offices.set(officeId, {
      id: officeId,
      ownerId: "owner-a",
      name: "Part A Office",
      inviteCode: invite,
      isDemo: false,
      templateId: "company",
      floorTheme: "warm",
      maxPeople: 30,
      layoutConfig: {
        slots: {
          "team-1": {
            slotId: "team-1",
            teamId: "t-eng",
            isClosed: true,
            accessMode: "team_only",
          },
        },
      },
    });
    store.teams.set("t-eng", {
      id: "t-eng",
      officeId,
      name: "Engineering",
      slug: "engineering",
      color: "#2f6fed",
      isClosed: true,
      accessMode: "team_only",
      inviteToken: "eng_secret_token_9999",
    });
    store.tokens.set("tok-in", { userId: "user-in", isAnonymous: true });
    store.tokens.set("tok-out", { userId: "user-out", isAnonymous: true });

    const meta = (await (await fetch(`${baseHttp}/offices/${invite}`)).json()) as {
      roomId: string;
    };

    const insider = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      {
        name: "Insider",
        avatarId: 0,
        accessToken: "tok-in",
        inviteCode: invite,
        teamId: "t-eng",
        teamInviteToken: "eng_secret_token_9999",
      },
      OfficeState,
    );
    const outsider = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      {
        name: "Outsider",
        avatarId: 1,
        accessToken: "tok-out",
        inviteCode: invite,
      },
      OfficeState,
    );

    const inTokens: MediaTokenPayload[] = [];
    const outTokens: MediaTokenPayload[] = [];
    insider.onMessage(MSG.mediaToken, (t: MediaTokenPayload) => inTokens.push(t));
    outsider.onMessage(MSG.mediaToken, (t: MediaTokenPayload) => outTokens.push(t));

    insider.send(MSG.mediaToken, {});
    outsider.send(MSG.mediaToken, {});
    await waitFor(() => inTokens.length === 1 && outTokens.length === 1);

    // Insider gets the isolated "team-1" LiveKit room; Outsider ONLY gets "open" — never "team-1".
    expect(inTokens[0]!.areaId).toBe("team-1");
    expect(outTokens[0]!.areaId).toBe("open");
    expect(inTokens[0]!.roomName).not.toBe(outTokens[0]!.roomName);

    // Raising hand clears when leaving.
    insider.send(MSG.emote, { emote: "raise_hand" });
    await waitFor(() => outsider.state.players.get(insider.sessionId)?.emote === "raise_hand");
    await insider.leave(true);
    await waitFor(() => !outsider.state.players.has(insider.sessionId));

    await outsider.leave(true);
  });

  it("prunes stale demo chat messages automatically", async () => {
    const officeId = "demo-prune-test";
    await store.insertMessage({
      officeId,
      areaId: "office",
      userId: "u1",
      displayName: "Old",
      body: "old msg",
    });
    // Backdate first message by 2 hours.
    store.messages[0]!.createdAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    await store.insertMessage({
      officeId,
      areaId: "office",
      userId: "u2",
      displayName: "Fresh",
      body: "fresh msg",
    });

    const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const deleted = await store.clearMessagesOlderThan(officeId, cutoff);
    expect(deleted).toBe(1);
    const remaining = await store.listMessages(officeId, "office", 50);
    expect(remaining.map((m) => m.displayName)).toEqual(["Fresh"]);
  });
});
