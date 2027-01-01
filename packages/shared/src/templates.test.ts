import { describe, expect, it } from "vitest";
import {
  TEMPLATE_DEFINITIONS,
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
});
