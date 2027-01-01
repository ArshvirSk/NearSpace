import { Client, type Room } from "@colyseus/sdk";
import {
  ANNOUNCEMENTS_CHANNEL_ID,
  MSG,
  dmAreaKey,
  teamChannelId,
  type ChatHistoryPayload,
  type ChatRecord,
  type OfficeState,
  type ServerErrorPayload,
} from "@nearspace/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LiveKitMediaService } from "./media";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

const store = new InMemoryDataStore(true);
const port = 27670 + Math.floor(Math.random() * 1000);
const baseHttp = `http://localhost:${port}`;
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>>;

const OFFICE_ID = "office-v6d";
const INVITE = "v6d-invite01";

beforeAll(async () => {
  server = await startServer(port, {
    mediaService: new LiveKitMediaService(null),
    dataStore: store,
  });
});

beforeEach(async () => {
  store.offices.clear();
  store.teams.clear();
  store.members.clear();
  store.blocked.clear();
  store.messages = [];
  store.tokens.clear();

  store.offices.set(OFFICE_ID, {
    id: OFFICE_ID,
    ownerId: "owner-1",
    name: "Acme HQ",
    inviteCode: INVITE,
    isDemo: false,
    templateId: "studio",
    floorTheme: "warm",
    maxPeople: 10,
  });
  store.tokens.set("tok-owner", { userId: "owner-1", isAnonymous: false });
  store.tokens.set("tok-admin", { userId: "admin-1", isAnonymous: false });
  store.tokens.set("tok-guest1", { userId: "guest-1", isAnonymous: true });
  store.tokens.set("tok-guest2", { userId: "guest-2", isAnonymous: true });

  await store.upsertMember({
    officeId: OFFICE_ID,
    userId: "admin-1",
    displayName: "Admin",
    avatarId: 1,
    teamId: null,
    role: "admin",
  });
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

async function joinAs(
  name: string,
  accessToken: string,
  extra?: { teamId?: string; teamInviteToken?: string },
): Promise<Room<OfficeState>> {
  const res = await fetch(`${baseHttp}/offices/${INVITE}`);
  expect(res.status).toBe(200);
  const { roomId } = (await res.json()) as { roomId: string };
  const client = new Client(wsUrl);
  return client.joinById<OfficeState>(roomId, {
    name,
    avatarId: 0,
    accessToken,
    inviteCode: INVITE,
    ...extra,
  });
}

describe("v6 Phase D: server-enforced channels & DMs", () => {
  it("allows owner and admin to post in #announcements, blocks regular members", async () => {
    const owner = await joinAs("Owner", "tok-owner");
    const admin = await joinAs("Admin", "tok-admin");
    const guest = await joinAs("Guest", "tok-guest1");

    const guestMsgs: ChatRecord[] = [];
    const guestErrors: ServerErrorPayload[] = [];
    guest.onMessage(MSG.chatNew, (m: ChatRecord) => guestMsgs.push(m));
    guest.onMessage(MSG.error, (e: ServerErrorPayload) => guestErrors.push(e));

    // Guest tries to post in #announcements -> rejected server-side
    guest.send(MSG.chat, {
      scope: "channel",
      channelId: ANNOUNCEMENTS_CHANNEL_ID,
      body: "Unauthorized announcement",
    });
    await waitFor(() => guestErrors.some((e) => e.scope === "chat" && e.code === "forbidden"));

    // Owner posts -> delivered to guest
    owner.send(MSG.chat, {
      scope: "channel",
      channelId: ANNOUNCEMENTS_CHANNEL_ID,
      body: "Welcome to Acme HQ",
    });
    // Admin posts -> delivered to guest
    admin.send(MSG.chat, {
      scope: "channel",
      channelId: ANNOUNCEMENTS_CHANNEL_ID,
      body: "Standup at 10am",
    });

    await waitFor(
      () =>
        guestMsgs.some((m) => m.body === "Welcome to Acme HQ") &&
        guestMsgs.some((m) => m.body === "Standup at 10am"),
    );
    expect(guestMsgs.some((m) => m.body === "Unauthorized announcement")).toBe(false);

    await Promise.all([owner.leave(), admin.leave(), guest.leave()]);
  });

  it("enforces team_only channel read and write privacy on the server", async () => {
    const secretTeam = await store.createTeam({
      officeId: OFFICE_ID,
      name: "Security",
      color: "#ef4444",
      isClosed: true,
      accessMode: "team_only",
    });
    const chId = teamChannelId(secretTeam.slug);

    const member = await joinAs("SecMember", "tok-guest1", {
      teamId: secretTeam.id,
      teamInviteToken: secretTeam.inviteToken ?? undefined,
    });
    const outsider = await joinAs("Outsider", "tok-guest2");

    const memberMsgs: ChatRecord[] = [];
    const outsiderMsgs: ChatRecord[] = [];
    const outsiderErrors: ServerErrorPayload[] = [];
    member.onMessage(MSG.chatNew, (m: ChatRecord) => memberMsgs.push(m));
    outsider.onMessage(MSG.chatNew, (m: ChatRecord) => outsiderMsgs.push(m));
    outsider.onMessage(MSG.error, (e: ServerErrorPayload) => outsiderErrors.push(e));

    // Member posts to secret team channel
    member.send(MSG.chat, { scope: "channel", channelId: chId, body: "Top secret plan" });
    await waitFor(() => memberMsgs.some((m) => m.body === "Top secret plan"));

    // Outsider tries to load history or post -> rejected
    outsider.send(MSG.chatLoad, { scope: "channel", channelId: chId });
    outsider.send(MSG.chat, { scope: "channel", channelId: chId, body: "Sneak in" });
    await waitFor(() => outsiderErrors.filter((e) => e.code === "forbidden").length >= 2);

    // Outsider must never have received the secret message
    expect(outsiderMsgs.some((m) => m.body === "Top secret plan")).toBe(false);

    await Promise.all([member.leave(), outsider.leave()]);
  });

  it("delivers DMs only to the two participants and persists history per pair", async () => {
    const alice = await joinAs("Alice", "tok-guest1");
    const bob = await joinAs("Bob", "tok-guest2");
    const owner = await joinAs("Owner", "tok-owner");

    const bobMsgs: ChatRecord[] = [];
    const ownerMsgs: ChatRecord[] = [];
    const aliceHist: ChatHistoryPayload[] = [];
    bob.onMessage(MSG.chatNew, (m: ChatRecord) => bobMsgs.push(m));
    owner.onMessage(MSG.chatNew, (m: ChatRecord) => ownerMsgs.push(m));
    alice.onMessage(MSG.chatHistory, (h: ChatHistoryPayload) => aliceHist.push(h));

    alice.send(MSG.chat, { scope: "dm", targetUserId: "guest-2", body: "Hey Bob, quick sync?" });
    await waitFor(() => bobMsgs.some((m) => m.body === "Hey Bob, quick sync?"));
    expect(bobMsgs[0]?.areaId).toBe(dmAreaKey("guest-1", "guest-2"));
    expect(ownerMsgs.some((m) => m.body === "Hey Bob, quick sync?")).toBe(false);

    // Alice reloads DM history
    alice.send(MSG.chatLoad, { scope: "dm", targetUserId: "guest-2" });
    await waitFor(() =>
      aliceHist.some(
        (h) => h.scope === "dm" && h.messages.some((m) => m.body === "Hey Bob, quick sync?"),
      ),
    );

    await Promise.all([alice.leave(), bob.leave(), owner.leave()]);
  });
});
