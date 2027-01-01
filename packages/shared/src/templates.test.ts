import { describe, expect, it } from "vitest";
import {
  TEMPLATE_DEFINITIONS,
  TILE_SIZE,
  applyClosedSlotWalls,
  canEnterSlot,
  effectiveAreaAt,
  findTeamSpawnPoint,
  getMapForTemplate,
  isBoxBlocked,
  officeMap,
  parseLayoutConfig,
  resolveOfficeSlots,
  slugifyTeamName,
  type PublicTeamInfo,
} from "./index";

describe("templates & slots", () => {
  it("defines studio (10), company (30), and campus (40) with valid walkable spawn points", () => {
    expect(TEMPLATE_DEFINITIONS.studio.maxPeople).toBe(10);
    expect(TEMPLATE_DEFINITIONS.studio.teamSlotCount).toBe(2);
    expect(TEMPLATE_DEFINITIONS.company.maxPeople).toBe(30);
    expect(TEMPLATE_DEFINITIONS.campus.maxPeople).toBe(40);
    expect(TEMPLATE_DEFINITIONS.campus.teamSlotCount).toBe(8);
    expect(TEMPLATE_DEFINITIONS.campus.slots.some((s) => s.defaultType === "town_hall")).toBe(true);

    for (const tpl of Object.values(TEMPLATE_DEFINITIONS)) {
      const tplMap = getMapForTemplate(tpl.id);
      for (const s of tpl.slots) {
        expect(
          isBoxBlocked(tplMap, s.spawnX, s.spawnY),
          `${tpl.id}/${s.id} spawn should be walkable`,
        ).toBe(false);
      }
    }
  });

  it("merges slot overrides and assigned team metadata", () => {
    const teams: PublicTeamInfo[] = [
      {
        id: "t-eng",
        name: "Platform Eng",
        slug: "engineering",
        color: "#0ea5e9",
        isClosed: true,
        accessMode: "team_only",
      },
    ];
    const layout = parseLayoutConfig({
      slots: {
        "team-1": { slotId: "team-1", teamId: "t-eng", name: "Platform Bay" },
      },
    });
    const resolved = resolveOfficeSlots("company", layout, teams);
    const s1 = resolved.find((s) => s.id === "team-1")!;
    expect(s1.name).toBe("Platform Bay");
    expect(s1.color).toBe("#0ea5e9");
    expect(s1.isClosed).toBe(true);
    expect(s1.accessMode).toBe("team_only");

    const spawn = findTeamSpawnPoint(resolved, "t-eng", officeMap.spawn);
    expect(spawn).toEqual({ x: s1.spawnX, y: s1.spawnY });
    expect(findTeamSpawnPoint(resolved, "unknown", officeMap.spawn)).toEqual(officeMap.spawn);

    // Phase D: closed team_only access rules & isolated areaId
    expect(canEnterSlot(s1, { isOwner: false, teamId: null })).toBe(false);
    expect(canEnterSlot(s1, { isOwner: false, teamId: "t-eng" })).toBe(true);
    expect(canEnterSlot(s1, { isOwner: true, teamId: null })).toBe(true);
    expect(effectiveAreaAt(officeMap, resolved, s1.spawnX, s1.spawnY).areaId).toBe("team-1");

    const focusSlot = resolved.find((s) => s.id === "focus-1")!;
    expect(effectiveAreaAt(officeMap, resolved, focusSlot.spawnX, focusSlot.spawnY)).toMatchObject({
      areaId: "focus-1",
      spaceType: "focus",
    });
  });

  it("slugifies team names safely", () => {
    expect(slugifyTeamName("People & HR")).toBe("people-hr");
    expect(slugifyTeamName("  Design Team 2! ")).toBe("design-team-2");
    expect(slugifyTeamName("???")).toBe("team");
  });

  it("blocks perimeter wall tiles of dynamically closed slots while keeping the sliding door open", () => {
    const base = getMapForTemplate("company");
    const layout = parseLayoutConfig({
      slots: {
        "lounge-1": { slotId: "lounge-1", isClosed: true },
      },
    });
    const resolved = resolveOfficeSlots("company", layout, []);
    const lounge = resolved.find((s) => s.id === "lounge-1")!;
    const withWalls = applyClosedSlotWalls(base, resolved);

    const x0 = Math.floor(lounge.x / TILE_SIZE);
    const y0 = Math.floor(lounge.y / TILE_SIZE);
    const x1 = Math.floor((lounge.x + lounge.width) / TILE_SIZE) - 1;
    const y1 = Math.floor((lounge.y + lounge.height) / TILE_SIZE) - 1;
    const doorOnSouth = y0 <= 12;
    const doorY = doorOnSouth ? y1 : y0;
    const doorX = Math.floor((x0 + x1) / 2);

    // Glass walls are now blocked (west wall + non-door south/north wall)
    expect(withWalls.blocked[Math.floor((y0 + y1) / 2) * withWalls.tilesWide + x0]).toBe(1);
    expect(withWalls.blocked[y0 * withWalls.tilesWide + x0 + 1]).toBe(1);
    // 2-tile sliding door stays walkable (not newly blocked by applyClosedSlotWalls)
    expect(withWalls.blocked[doorY * withWalls.tilesWide + doorX]).toBe(
      base.blocked[doorY * base.tilesWide + doorX],
    );
    expect(withWalls.blocked[doorY * withWalls.tilesWide + doorX + 1]).toBe(
      base.blocked[doorY * base.tilesWide + doorX + 1],
    );
  });
});
