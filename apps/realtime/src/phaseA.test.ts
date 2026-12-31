import { Client } from "@colyseus/sdk";
import {
  MSG,
  OfficeState,
  type MemberProfile,
  type ProfileUpdatedPayload,
  type PublicTeamInfo,
  type ServerErrorPayload,
} from "@nearspace/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

const store = new InMemoryDataStore(true);
const port = 28670 + Math.floor(Math.random() * 1000);
const baseHttp = `http://localhost:${port}`;
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>>;

const OFFICE_ID = "office-v2";
const INVITE = "acme-v2";
const OPEN_TEAM_ID = "team-eng";
const CLOSED_TEAM_ID = "team-exec";
const CLOSED_SECRET = "secret_exec_token_12345";

beforeAll(async () => {
  server = await startServer(port, { dataStore: store });
});
beforeEach(() => {
  store.offices.clear();
  store.teams.clear();
  store.members.clear();
  store.blocked.clear();
  store.tokens.clear();

  store.offices.set(OFFICE_ID, {
    id: OFFICE_ID,
    ownerId: "owner-1",
    name: "Acme v2",
    inviteCode: INVITE,
    isDemo: false,
    templateId: "company",
    floorTheme: "warm",
    maxPeople: 30,
  });
  store.teams.set(OPEN_TEAM_ID, {
    id: OPEN_TEAM_ID,
    officeId: OFFICE_ID,
    name: "Engineering",
    slug: "engineering",
    color: "#2f6fed",
    isClosed: false,
    accessMode: "everyone",
    inviteToken: null,
  });
  store.teams.set(CLOSED_TEAM_ID, {
    id: CLOSED_TEAM_ID,
    officeId: OFFICE_ID,
    name: "Leadership",
    slug: "leadership",
    color: "#8b5cf6",
    isClosed: true,
    accessMode: "team_only",
    inviteToken: CLOSED_SECRET,
  });
  store.tokens.set("tok-owner", { userId: "owner-1", isAnonymous: false });
  store.tokens.set("tok-guest", { userId: "guest-1", isAnonymous: true });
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

interface ResolveResponse {
  officeId: string;
  roomId: string;
  teams: Array<PublicTeamInfo & { inviteToken?: string }>;
  rememberedMember: MemberProfile | null;
  isBlocked: boolean;
  templateId: string;
  floorTheme: string;
  maxPeople: number;
}

describe("Phase A: remembered members and team access security", () => {
  it("never exposes team invite_token to clients", async () => {
    const res = await fetch(`${baseHttp}/offices/${INVITE}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as ResolveResponse;
    expect(body.templateId).toBe("company");
    expect(body.maxPeople).toBe(30);
    expect(body.teams).toHaveLength(2);
    for (const t of body.teams) {
      expect(t.inviteToken).toBeUndefined();
      expect("invite_token" in t).toBe(false);
    }
  });

  it("remembers returning members and never restores a blocked member", async () => {
    const res1 = await fetch(`${baseHttp}/offices/${INVITE}`);
    const { roomId } = (await res1.json()) as ResolveResponse;

    const room = await new Client(wsUrl).joinById<OfficeState>(
      roomId,
      {
        name: "Maya",
        avatarId: 4,
        accessToken: "tok-guest",
        inviteCode: INVITE,
        teamSlug: "engineering",
      },
      OfficeState,
    );
    await waitFor(() => room.state.players.has(room.sessionId));
    expect(room.state.players.get(room.sessionId)?.teamId).toBe(OPEN_TEAM_ID);
    await room.leave();

    // Returning request returns saved profile.
    const res2 = await fetch(`${baseHttp}/offices/${INVITE}`, {
      headers: { Authorization: "Bearer tok-guest" },
    });
    const body2 = (await res2.json()) as ResolveResponse;
    expect(body2.isBlocked).toBe(false);
    expect(body2.rememberedMember?.displayName).toBe("Maya");
    expect(body2.rememberedMember?.avatarId).toBe(4);
    expect(body2.rememberedMember?.teamId).toBe(OPEN_TEAM_ID);

    // Block user: server must NOT return their saved profile.
    store.blocked.add(`${OFFICE_ID}:guest-1`);
    const res3 = await fetch(`${baseHttp}/offices/${INVITE}`, {
      headers: { Authorization: "Bearer tok-guest" },
    });
    const body3 = (await res3.json()) as ResolveResponse;
    expect(body3.isBlocked).toBe(true);
    expect(body3.rememberedMember).toBeNull();
  });

  it("prevents joining or switching into a team_only team via slug alone", async () => {
    const res = await fetch(`${baseHttp}/offices/${INVITE}`);
    const { roomId } = (await res.json()) as ResolveResponse;

    // 1. Passing teamSlug of a team_only team silently falls back to no team (never grants access).
    const room = await new Client(wsUrl).joinById<OfficeState>(
      roomId,
      {
        name: "Snooper",
        avatarId: 1,
        accessToken: "tok-guest",
        inviteCode: INVITE,
        teamSlug: "leadership",
      },
      OfficeState,
    );
    await waitFor(() => room.state.players.has(room.sessionId));
    expect(room.state.players.get(room.sessionId)?.teamId).toBe("");

    // 2. Trying to switch to team_only via profile:update without secret token is rejected.
    let err: ServerErrorPayload | undefined;
    room.onMessage(MSG.error, (e: ServerErrorPayload) => {
      err = e;
    });
    room.send(MSG.profileUpdate, { teamId: CLOSED_TEAM_ID });
    await waitFor(() => err?.code === "team_forbidden");
    expect(room.state.players.get(room.sessionId)?.teamId).toBe("");

    // 3. Updating name, avatar and joining an open team succeeds and persists.
    let updated: ProfileUpdatedPayload | undefined;
    room.onMessage(MSG.profileUpdated, (u: ProfileUpdatedPayload) => {
      updated = u;
    });
    room.send(MSG.profileUpdate, { name: "Maya V2", avatarId: 6, teamId: OPEN_TEAM_ID });
    await waitFor(
      () =>
        updated?.name === "Maya V2" &&
        room.state.players.get(room.sessionId)?.teamId === OPEN_TEAM_ID,
    );
    const saved = await store.getMember(OFFICE_ID, "guest-1");
    expect(saved?.displayName).toBe("Maya V2");
    expect(saved?.avatarId).toBe(6);
    expect(saved?.teamId).toBe(OPEN_TEAM_ID);

    // 4. Switching into team_only WITH the secret token succeeds.
    updated = undefined;
    room.send(MSG.profileUpdate, { teamId: CLOSED_TEAM_ID, teamInviteToken: CLOSED_SECRET });
    await waitFor(
      () =>
        updated?.teamId === CLOSED_TEAM_ID &&
        room.state.players.get(room.sessionId)?.teamId === CLOSED_TEAM_ID,
    );

    await room.leave();
  });

  it("rejects direct joinById with teamId of a team_only team without token, and allows owner", async () => {
    const res = await fetch(`${baseHttp}/offices/${INVITE}`);
    const { roomId } = (await res.json()) as ResolveResponse;

    await expect(
      new Client(wsUrl).joinById(
        roomId,
        {
          name: "Bypass",
          avatarId: 0,
          accessToken: "tok-guest",
          inviteCode: INVITE,
          teamId: CLOSED_TEAM_ID,
        },
        OfficeState,
      ),
    ).rejects.toBeTruthy();

    const ownerRoom = await new Client(wsUrl).joinById<OfficeState>(
      roomId,
      {
        name: "Boss",
        avatarId: 0,
        accessToken: "tok-owner",
        inviteCode: INVITE,
        teamId: CLOSED_TEAM_ID,
      },
      OfficeState,
    );
    await waitFor(() => ownerRoom.state.players.has(ownerRoom.sessionId));
    expect(ownerRoom.state.players.get(ownerRoom.sessionId)?.teamId).toBe(CLOSED_TEAM_ID);
    await ownerRoom.leave();
  });
});
