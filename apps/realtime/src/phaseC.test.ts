import { Client } from "@colyseus/sdk";
import {
  MSG,
  OfficeState,
  TEMPLATE_DEFINITIONS,
  officeMap,
  type MoveCorrection,
  type OfficeConfigPayload,
  type ProfileUpdatedPayload,
  type ServerErrorPayload,
} from "@nearspace/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

const store = new InMemoryDataStore(true);
const port = 29670 + Math.floor(Math.random() * 1000);
const baseHttp = `http://localhost:${port}`;
const wsUrl = `ws://localhost:${port}`;
let server: Awaited<ReturnType<typeof startServer>>;

const OFFICE_ID = "office-phase-c";
const INVITE = "phase-c-office";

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
    name: "Phase C HQ",
    inviteCode: INVITE,
    isDemo: false,
    templateId: "company",
    floorTheme: "warm",
    maxPeople: 30,
    layoutConfig: { slots: {} },
  });
  store.tokens.set("tok-owner", { userId: "owner-1", isAnonymous: false });
  store.tokens.set("tok-guest", { userId: "guest-1", isAnonymous: true });
  store.tokens.set("tok-guest-2", { userId: "guest-2", isAnonymous: true });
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

describe("Phase C: templates, live team CRUD, team spawn & stranded relocation", () => {
  it("owner creates, renames (fixed slug), assigns slot, spawns members there, and relocates outsiders when closed", async () => {
    const res = await fetch(`${baseHttp}/offices/${INVITE}`);
    expect(res.status).toBe(200);
    const meta = (await res.json()) as { roomId: string; templateId: string };
    expect(meta.templateId).toBe("company");

    const owner = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      { name: "Owner", avatarId: 0, accessToken: "tok-owner", inviteCode: INVITE },
      OfficeState,
    );
    const guest = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      { name: "Guest", avatarId: 1, accessToken: "tok-guest", inviteCode: INVITE },
      OfficeState,
    );

    const guestConfigs: OfficeConfigPayload[] = [];
    const guestErrors: ServerErrorPayload[] = [];
    const guestFixes: MoveCorrection[] = [];
    const guestProfiles: ProfileUpdatedPayload[] = [];
    guest.onMessage(MSG.officeConfig, (c: OfficeConfigPayload) => guestConfigs.push(c));
    guest.onMessage(MSG.error, (e: ServerErrorPayload) => guestErrors.push(e));
    guest.onMessage(MSG.moveCorrect, (f: MoveCorrection) => guestFixes.push(f));
    guest.onMessage(MSG.profileUpdated, (p: ProfileUpdatedPayload) => guestProfiles.push(p));

    // 1. Non-owner cannot create a team or update a slot.
    guest.send(MSG.ownerTeamCreate, { name: "Hackers", color: "#ef4444" });
    await waitFor(() => guestErrors.some((e) => e.code === "forbidden"));

    // 2. Owner creates a team assigned to team-1 (Engineering slot).
    owner.send(MSG.ownerTeamCreate, {
      name: "Core Eng",
      color: "#2f6fed",
      isClosed: false,
      accessMode: "everyone",
      slotId: "team-1",
    });
    await waitFor(() => guestConfigs.some((c) => c.teams.some((t) => t.name === "Core Eng")));
    const createdTeam = guestConfigs.at(-1)!.teams.find((t) => t.name === "Core Eng")!;
    expect(createdTeam.slug).toBe("core-eng");

    // 3. Owner renames team -> slug stays fixed ("core-eng").
    owner.send(MSG.ownerTeamUpdate, {
      teamId: createdTeam.id,
      name: "Platform Eng",
      color: "#0ea5e9",
    });
    await waitFor(() =>
      guestConfigs.some((c) =>
        c.teams.some((t) => t.id === createdTeam.id && t.name === "Platform Eng"),
      ),
    );
    const renamed = guestConfigs.at(-1)!.teams.find((t) => t.id === createdTeam.id)!;
    expect(renamed.slug).toBe("core-eng");
    expect(renamed.color).toBe("#0ea5e9");

    // 4. New member picking that team spawns inside team-1's area, not at reception!
    const joiner = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      {
        name: "EngMember",
        avatarId: 2,
        accessToken: "tok-guest-2",
        inviteCode: INVITE,
        teamId: createdTeam.id,
      },
      OfficeState,
    );
    const team1Slot = TEMPLATE_DEFINITIONS.company.slots.find((s) => s.id === "team-1")!;
    await waitFor(() => {
      const p = joiner.state.players.get(joiner.sessionId);
      return Boolean(p && Math.hypot(p.x - team1Slot.spawnX, p.y - team1Slot.spawnY) < 80);
    });

    // 5. Owner assigns guest to team-1, then owner switches team-1 to closed team_only while guest is removed from team -> guest in slot gets relocated to reception.
    owner.send(MSG.ownerAssignTeam, { sessionId: guest.sessionId, teamId: createdTeam.id });
    await waitFor(() => guestProfiles.some((p) => p.teamId === createdTeam.id));

    // Delete team -> clears teamId on live players and detaches slot.
    owner.send(MSG.ownerTeamDelete, { teamId: createdTeam.id });
    await waitFor(() => !guestConfigs.at(-1)!.teams.some((t) => t.id === createdTeam.id));
    await waitFor(() => joiner.state.players.get(joiner.sessionId)?.teamId === "");

    // Now joiner is still standing inside team-1 with no team!
    // Owner locks team-1 as closed + team_only -> joiner must be relocated to reception.
    const joinerFixes: MoveCorrection[] = [];
    joiner.onMessage(MSG.moveCorrect, (f: MoveCorrection) => joinerFixes.push(f));
    owner.send(MSG.ownerSlotUpdate, {
      slotId: "team-1",
      isClosed: true,
      accessMode: "team_only",
    });
    await waitFor(() => joinerFixes.length > 0);
    const fix = joinerFixes.at(-1)!;
    expect(Math.hypot(fix.x - officeMap.spawn.x, fix.y - officeMap.spawn.y)).toBeLessThan(120);

    await owner.leave();
    await guest.leave();
    await joiner.leave();
  });

  it("evicts a stale/dropped session for the same userId immediately on reload/rejoin (no duplicate avatar)", async () => {
    const res = await fetch(`${baseHttp}/offices/${INVITE}`);
    expect(res.status).toBe(200);
    const meta = (await res.json()) as { roomId: string };

    const first = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      { name: "ReloadUser", avatarId: 3, accessToken: "tok-guest", inviteCode: INVITE },
      OfficeState,
    );
    await waitFor(() => first.state.players.size === 1);

    // Simulate a sudden browser reload: unclean drop (no consented leave), then immediate rejoin with same userId.
    first.leave(false);
    await sleep(60);

    const second = await new Client(wsUrl).joinById<OfficeState>(
      meta.roomId,
      { name: "ReloadUser", avatarId: 3, accessToken: "tok-guest", inviteCode: INVITE },
      OfficeState,
    );
    await waitFor(() => second.state.players.has(second.sessionId));
    expect(second.state.players.size).toBe(1);
    await second.leave(true);
  });
});
