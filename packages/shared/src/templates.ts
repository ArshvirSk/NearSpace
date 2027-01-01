import { z } from "zod";
import { TEMPLATE_MAX_PEOPLE, TILE_SIZE } from "./constants";
import { floorDataSchema } from "./floorData";
import { areaAt, type OfficeMap } from "./map";
import type { AccessMode, PublicTeamInfo, TemplateId } from "./protocol";

export const spaceTypeSchema = z.enum([
  "team",
  "meeting_small",
  "meeting_large",
  "focus",
  "lounge",
  "cafeteria",
  "town_hall",
  "reception",
]);
export type SpaceType = z.infer<typeof spaceTypeSchema>;

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const slotOverrideSchema = z.object({
  slotId: z.string().min(1).max(48),
  name: z.string().trim().min(1).max(48).optional(),
  spaceType: spaceTypeSchema.optional(),
  color: hexColorSchema.optional(),
  teamId: z.string().min(1).max(64).nullable().optional(),
  isClosed: z.boolean().optional(),
  accessMode: z.enum(["everyone", "team_only"]).optional(),
});
export type SlotOverride = z.infer<typeof slotOverrideSchema>;

export const entryPointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

export const floorVersionSchema = z.object({
  id: z.string().min(1).max(64),
  savedAt: z.string().min(1).max(64),
  savedBy: z.string().min(1).max(40),
  floorData: floorDataSchema,
});
export type FloorVersion = z.infer<typeof floorVersionSchema>;

export const layoutConfigSchema = z.object({
  slots: z.record(z.string().min(1).max(48), slotOverrideSchema).default({}),
  entryPoint: entryPointSchema.optional(),
  floorData: floorDataSchema.optional(),
  floorVersions: z.array(floorVersionSchema).max(10).optional(),
});
export type LayoutConfig = z.infer<typeof layoutConfigSchema>;

export interface SlotDefinition {
  id: string;
  defaultName: string;
  defaultType: SpaceType;
  defaultColor: string;
  /** Default areaId on the map ("open" or a private room id). */
  areaId: string;
  isClosedByDefault: boolean;
  editable: boolean;
  /** Bounds in map pixels (32 px tiles). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Safe walkable spawn point inside the slot (px). */
  spawnX: number;
  spawnY: number;
}

export interface TemplateDefinition {
  id: TemplateId;
  name: string;
  summary: string;
  maxPeople: number;
  teamSlotCount: number;
  defaultTeams: { name: string; color: string; slotId: string }[];
  slots: SlotDefinition[];
}

export interface ResolvedSlot extends SlotDefinition {
  name: string;
  spaceType: SpaceType;
  color: string;
  teamId: string | null;
  isClosed: boolean;
  accessMode: AccessMode;
}

const T = TILE_SIZE;
const slotRect = (
  id: string,
  defaultName: string,
  defaultType: SpaceType,
  defaultColor: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  spawnTx: number,
  spawnTy: number,
  opts: { areaId?: string; isClosedByDefault?: boolean; editable?: boolean } = {},
): SlotDefinition => ({
  id,
  defaultName,
  defaultType,
  defaultColor,
  areaId: opts.areaId ?? "open",
  isClosedByDefault: opts.isClosedByDefault ?? false,
  editable: opts.editable ?? true,
  x: x0 * T,
  y: y0 * T,
  width: (x1 - x0 + 1) * T,
  height: (y1 - y0 + 1) * T,
  spawnX: (spawnTx + 0.5) * T,
  spawnY: (spawnTy + 0.5) * T,
});

const COMPANY_SLOTS: SlotDefinition[] = [
  slotRect("team-1", "Engineering", "team", "#2f6fed", 1, 1, 13, 12, 7, 10),
  slotRect("team-2", "Design", "team", "#c66527", 15, 1, 27, 11, 21, 10),
  slotRect("team-3", "Product", "team", "#3d5d82", 1, 16, 13, 23, 7, 22),
  slotRect("team-4", "Operations", "team", "#947738", 1, 25, 13, 30, 7, 26),
  slotRect("central-lounge", "Central Lounge", "lounge", "#947738", 16, 14, 27, 20, 19, 17),
  slotRect("focus-1", "Focus Zone", "focus", "#409c62", 30, 13, 36, 21, 33, 17),
  slotRect("meeting-a", "Meeting room A", "meeting_small", "#1d4ed8", 30, 1, 36, 8, 33, 7, {
    areaId: "room-a",
    isClosedByDefault: true,
  }),
  slotRect("meeting-b", "Meeting room B", "meeting_large", "#1d4ed8", 38, 1, 46, 8, 42, 7, {
    areaId: "room-b",
    isClosedByDefault: true,
  }),
  slotRect("cafe-1", "Cafeteria", "cafeteria", "#947738", 38, 13, 46, 22, 42, 15),
  slotRect("lounge-1", "Lounge", "lounge", "#c66527", 30, 24, 46, 30, 38, 27),
  slotRect("reception", "Reception", "reception", "#5b4128", 15, 23, 27, 30, 23, 27, {
    editable: false,
  }),
];

const STUDIO_SLOTS: SlotDefinition[] = [
  slotRect("team-1", "Engineering", "team", "#2f6fed", 1, 1, 7, 8, 5, 5),
  slotRect("team-2", "Design", "team", "#c66527", 1, 11, 7, 16, 5, 14),
  slotRect("lounge-1", "Central Lounge", "lounge", "#947738", 10, 2, 16, 9, 11, 5),
  slotRect("cafe-1", "Coffee Bar", "cafeteria", "#947738", 19, 12, 24, 16, 21, 13),
  slotRect("meeting-a", "Meeting room A", "meeting_small", "#1d4ed8", 19, 1, 24, 8, 21, 7, {
    areaId: "room-a",
    isClosedByDefault: true,
  }),
  slotRect("reception", "Reception", "reception", "#5b4128", 10, 12, 16, 16, 13, 15, {
    editable: false,
  }),
];

const CAMPUS_SLOTS: SlotDefinition[] = [
  slotRect("team-1", "Engineering", "team", "#2f6fed", 1, 1, 11, 10, 6, 6),
  slotRect("team-2", "Design", "team", "#c66527", 13, 1, 22, 10, 18, 8),
  slotRect("team-7", "Sales", "team", "#0ea5e9", 24, 1, 33, 10, 29, 8),
  slotRect("team-3", "Product", "team", "#3d5d82", 1, 13, 11, 22, 6, 17),
  slotRect("team-6", "People & HR", "team", "#7c3aed", 1, 25, 11, 36, 6, 29),
  slotRect("central-atrium", "Central Atrium", "lounge", "#947738", 14, 13, 33, 23, 21, 17),
  slotRect("team-4", "Operations", "team", "#409c62", 36, 12, 44, 21, 41, 17),
  slotRect("team-5", "Growth", "team", "#947738", 46, 12, 54, 21, 51, 17),
  slotRect("team-8", "Support", "team", "#ec4899", 36, 25, 44, 36, 41, 30),
  slotRect("town-hall", "Town Hall", "town_hall", "#b45309", 46, 25, 54, 36, 50, 28),
  slotRect("meeting-a", "Meeting room A", "meeting_small", "#1d4ed8", 36, 1, 43, 8, 39, 7, {
    areaId: "room-a",
    isClosedByDefault: true,
  }),
  slotRect("meeting-b", "Meeting room B", "meeting_large", "#1d4ed8", 45, 1, 54, 8, 49, 7, {
    areaId: "room-b",
    isClosedByDefault: true,
  }),
  slotRect("reception", "Reception", "reception", "#5b4128", 14, 26, 33, 36, 23, 33, {
    editable: false,
  }),
];

export const TEMPLATE_DEFINITIONS: Record<TemplateId, TemplateDefinition> = {
  studio: {
    id: "studio",
    name: "Studio",
    summary: "2 team areas, 1 meeting room, lounge & reception — up to 10 people.",
    maxPeople: TEMPLATE_MAX_PEOPLE.studio,
    teamSlotCount: 2,
    defaultTeams: [
      { name: "Engineering", color: "#2f6fed", slotId: "team-1" },
      { name: "Design", color: "#c66527", slotId: "team-2" },
    ],
    slots: STUDIO_SLOTS,
  },
  company: {
    id: "company",
    name: "Company floor",
    summary: "4–6 flexible areas, 2 meeting rooms, focus zone, cafeteria & lounge — up to 30.",
    maxPeople: TEMPLATE_MAX_PEOPLE.company,
    teamSlotCount: 4,
    defaultTeams: [
      { name: "Engineering", color: "#2f6fed", slotId: "team-1" },
      { name: "Design", color: "#c66527", slotId: "team-2" },
      { name: "Product", color: "#3d5d82", slotId: "team-3" },
      { name: "Operations", color: "#947738", slotId: "team-4" },
    ],
    slots: COMPANY_SLOTS,
  },
  campus: {
    id: "campus",
    name: "Campus",
    summary: "8 team areas, Town Hall event space & 2 meeting rooms — up to 40 people.",
    maxPeople: TEMPLATE_MAX_PEOPLE.campus,
    teamSlotCount: 8,
    defaultTeams: [
      { name: "Engineering", color: "#2f6fed", slotId: "team-1" },
      { name: "Design", color: "#c66527", slotId: "team-2" },
      { name: "Product", color: "#3d5d82", slotId: "team-3" },
      { name: "Operations", color: "#409c62", slotId: "team-4" },
      { name: "Growth", color: "#947738", slotId: "team-5" },
      { name: "People & HR", color: "#7c3aed", slotId: "team-6" },
      { name: "Sales", color: "#0ea5e9", slotId: "team-7" },
      { name: "Support", color: "#ec4899", slotId: "team-8" },
    ],
    slots: CAMPUS_SLOTS,
  },
};

export const EMPTY_LAYOUT_CONFIG: LayoutConfig = { slots: {} };

/** Safely parses a raw JSONB `layout_config` into a validated `LayoutConfig`. */
export function parseLayoutConfig(raw: unknown): LayoutConfig {
  const parsed = layoutConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : { slots: {} };
}

/** Merges fixed template slots with owner overrides and team assignments. */
export function resolveOfficeSlots(
  templateId: TemplateId,
  layoutConfig: LayoutConfig | null | undefined,
  teams: PublicTeamInfo[],
): ResolvedSlot[] {
  const tpl = TEMPLATE_DEFINITIONS[templateId] ?? TEMPLATE_DEFINITIONS.company;
  const overrides = layoutConfig?.slots ?? {};
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const teamBySlug = new Map(teams.map((t) => [t.slug, t]));

  return tpl.slots.map((slot) => {
    const ov = overrides[slot.id];
    // Auto-match default teams by slug if no explicit slot override was set yet.
    const defaultMatch =
      ov?.teamId !== undefined ? null : (teamBySlug.get(slugifyTeamName(slot.defaultName)) ?? null);
    const assignedTeamId =
      ov?.teamId !== undefined ? ov.teamId : defaultMatch ? defaultMatch.id : null;
    const assignedTeam = assignedTeamId ? (teamById.get(assignedTeamId) ?? null) : null;

    return {
      ...slot,
      name: ov?.name ?? assignedTeam?.name ?? slot.defaultName,
      spaceType: ov?.spaceType ?? slot.defaultType,
      color: ov?.color ?? assignedTeam?.color ?? slot.defaultColor,
      teamId: assignedTeam ? assignedTeam.id : null,
      isClosed: ov?.isClosed ?? assignedTeam?.isClosed ?? slot.isClosedByDefault,
      accessMode: ov?.accessMode ?? assignedTeam?.accessMode ?? "everyone",
    };
  });
}

/** Finds the spawn point for a member's assigned team slot, or falls back to reception. */
export function findTeamSpawnPoint(
  slots: ResolvedSlot[],
  teamId: string | null | undefined,
  fallback: { x: number; y: number },
): { x: number; y: number } {
  if (!teamId) return fallback;
  const slot = slots.find((s) => s.teamId === teamId);
  if (!slot) return fallback;
  return { x: slot.spawnX, y: slot.spawnY };
}

/** Creates a fixed, URL-safe team slug from a team name. */
export function slugifyTeamName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return base || "team";
}

/** Finds the resolved template slot containing (x, y), if any. */
export function slotAt(slots: ResolvedSlot[], x: number, y: number): ResolvedSlot | null {
  for (const s of slots) {
    if (x >= s.x && x < s.x + s.width && y >= s.y && y < s.y + s.height) {
      return s;
    }
  }
  return null;
}

/** Returns whether a person may physically enter a slot (server & client enforced). */
export function canEnterSlot(
  slot: ResolvedSlot | null,
  ctx: { isOwner: boolean; teamId: string | null },
): boolean {
  if (!slot) return true;
  if (!slot.isClosed || slot.accessMode !== "team_only") return true;
  if (ctx.isOwner) return true;
  return Boolean(slot.teamId && ctx.teamId && slot.teamId === ctx.teamId);
}

/**
 * Overlays collision tiles for dynamically-closed open slots (`areaId === "open" && isClosed`)
 * matching the glass walls + 2-tile sliding door rendered by OfficeScene.
 * Used identically by client prediction, A* pathfinding, and server move validation.
 */
export function applyClosedSlotWalls(baseMap: OfficeMap, slots: ResolvedSlot[]): OfficeMap {
  const closedDynamic = slots.filter((s) => s.areaId === "open" && s.isClosed);
  if (closedDynamic.length === 0) return baseMap;

  const blocked = new Uint8Array(baseMap.blocked);
  const { tilesWide, tilesHigh } = baseMap;
  const mark = (tx: number, ty: number) => {
    if (tx >= 0 && tx < tilesWide && ty >= 0 && ty < tilesHigh) {
      blocked[ty * tilesWide + tx] = 1;
    }
  };

  for (const s of closedDynamic) {
    const x0 = Math.floor(s.x / TILE_SIZE);
    const y0 = Math.floor(s.y / TILE_SIZE);
    const x1 = Math.floor((s.x + s.width) / TILE_SIZE) - 1;
    const y1 = Math.floor((s.y + s.height) / TILE_SIZE) - 1;
    const doorOnSouth = y0 <= 12;
    const doorX = Math.floor((x0 + x1) / 2);

    for (let tx = x0; tx <= x1; tx++) {
      const isDoorTile = tx === doorX || tx === doorX + 1;
      if (y0 > 1 && !(!doorOnSouth && isDoorTile)) {
        mark(tx, y0);
      }
      if (y1 < tilesHigh - 2 && !(doorOnSouth && isDoorTile)) {
        mark(tx, y1);
      }
    }
    for (let ty = y0; ty <= y1; ty++) {
      if (x0 > 1) mark(x0, ty);
      if (x1 < tilesWide - 2) mark(x1, ty);
    }
  }

  return { ...baseMap, blocked };
}

/**
 * Computes the effective LiveKit/chat areaId at (x, y) given live template slots.
 * - Focus zones, Town Halls, private meeting rooms, and closed team areas each get their own areaId.
 * - Open team areas, lounge, cafeteria, and reception share the `"open"` floor.
 */
export function effectiveAreaAt(
  map: OfficeMap,
  slots: ResolvedSlot[],
  x: number,
  y: number,
): { areaId: string; spaceType: SpaceType | "open"; slot: ResolvedSlot | null } {
  const s = slotAt(slots, x, y);
  if (s) {
    if (s.spaceType === "focus" || s.spaceType === "town_hall") {
      return { areaId: s.id, spaceType: s.spaceType, slot: s };
    }
    if (s.areaId !== "open") {
      return { areaId: s.areaId, spaceType: s.spaceType, slot: s };
    }
    if (s.isClosed) {
      return { areaId: s.id, spaceType: s.spaceType, slot: s };
    }
    return { areaId: "open", spaceType: s.spaceType, slot: s };
  }
  return { areaId: areaAt(map, x, y), spaceType: "open", slot: null };
}
