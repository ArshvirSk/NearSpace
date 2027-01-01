import tilesV2 from "../../../assets/maps/tiles.json";
import { TILE_SIZE } from "./constants";
import type { FloorData, PlacedObject, TilePatch } from "./floorData";

const TILE_INDEX = tilesV2.index as Record<string, number>;

export interface RoomPrefabSpec {
  id: string;
  name: string;
  description: string;
  widthTiles: number;
  heightTiles: number;
  isPrivate: boolean;
  spaceType: "meeting_small" | "meeting_large" | "focus" | "lounge" | "team";
  accent: string;
  floorTileKey: string;
  hasWalls: boolean;
  furniture: Array<{
    catalogId: string;
    dx: number;
    dy: number;
    rotation: "up" | "down" | "left" | "right";
    color: string;
  }>;
}

export const FLOOR_BRUSH_OPTIONS: readonly {
  id: string;
  label: string;
  tileKey: string;
  hex: string;
}[] = [
  { id: "warm", label: "Warm Oak", tileKey: "FLOOR_WARM_A", hex: "#d4be9e" },
  { id: "slate", label: "Slate Stone", tileKey: "FLOOR_SLATE_A", hex: "#94a3b8" },
  { id: "studio", label: "Studio Light", tileKey: "FLOOR_STUDIO_A", hex: "#e7e5e4" },
  { id: "cafe", label: "Cafe Tile", tileKey: "FLOOR_CAFE", hex: "#e5e0d8" },
  { id: "meeting", label: "Meeting Carpet", tileKey: "FLOOR_MEETING_WARM", hex: "#cbd5e1" },
  { id: "focus", label: "Focus Carpet", tileKey: "FLOOR_FOCUS", hex: "#99b8b4" },
];

export const WALL_BRUSH_OPTIONS: readonly {
  id: "glass" | "solid";
  label: string;
  tileKeyH: string;
  tileKeyV: string;
}[] = [
  { id: "glass", label: "Glass wall", tileKeyH: "GLASS_H", tileKeyV: "GLASS_V" },
  { id: "solid", label: "Solid wall", tileKeyH: "WALL_MID", tileKeyV: "WALL_MID" },
];

export const ROOM_PREFABS: readonly RoomPrefabSpec[] = [
  {
    id: "meeting_8",
    name: "8-Person Meeting Room",
    description: "Glass walls, sliding door, private audio, 8 chairs",
    widthTiles: 8,
    heightTiles: 7,
    isPrivate: true,
    spaceType: "meeting_large",
    accent: "#2563eb",
    floorTileKey: "FLOOR_MEETING_WARM",
    hasWalls: true,
    furniture: [
      { catalogId: "table_conference", dx: 2, dy: 2, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 2, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 3, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 4, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 2, dy: 4, rotation: "up", color: "oak" },
      { catalogId: "chair_wood", dx: 3, dy: 4, rotation: "up", color: "oak" },
      { catalogId: "chair_wood", dx: 4, dy: 4, rotation: "up", color: "oak" },
      { catalogId: "chair_wood", dx: 1, dy: 2, rotation: "right", color: "oak" },
      { catalogId: "chair_wood", dx: 5, dy: 2, rotation: "left", color: "oak" },
    ],
  },
  {
    id: "meeting_2",
    name: "2-Person Huddle",
    description: "Compact private call booth with 2 seats",
    widthTiles: 5,
    heightTiles: 5,
    isPrivate: true,
    spaceType: "meeting_small",
    accent: "#0ea5e9",
    floorTileKey: "FLOOR_MEETING_WARM",
    hasWalls: true,
    furniture: [
      { catalogId: "table_round", dx: 2, dy: 2, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 1, dy: 2, rotation: "right", color: "oak" },
      { catalogId: "chair_wood", dx: 3, dy: 2, rotation: "left", color: "oak" },
    ],
  },
  {
    id: "meeting_4",
    name: "4-Person Meeting Room",
    description: "Private glass room with 4 seats",
    widthTiles: 6,
    heightTiles: 6,
    isPrivate: true,
    spaceType: "meeting_small",
    accent: "#2563eb",
    floorTileKey: "FLOOR_MEETING_WARM",
    hasWalls: true,
    furniture: [
      { catalogId: "table_round", dx: 2, dy: 2, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 2, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 2, dy: 3, rotation: "up", color: "oak" },
      { catalogId: "chair_wood", dx: 1, dy: 2, rotation: "right", color: "oak" },
      { catalogId: "chair_wood", dx: 3, dy: 2, rotation: "left", color: "oak" },
    ],
  },
  {
    id: "meeting_6",
    name: "6-Person Meeting Room",
    description: "Private conference room with 6 seats",
    widthTiles: 7,
    heightTiles: 6,
    isPrivate: true,
    spaceType: "meeting_large",
    accent: "#3b82f6",
    floorTileKey: "FLOOR_MEETING_WARM",
    hasWalls: true,
    furniture: [
      { catalogId: "table_conference", dx: 2, dy: 2, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 2, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 3, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 4, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 2, dy: 4, rotation: "up", color: "oak" },
      { catalogId: "chair_wood", dx: 3, dy: 4, rotation: "up", color: "oak" },
      { catalogId: "chair_wood", dx: 4, dy: 4, rotation: "up", color: "oak" },
    ],
  },
  {
    id: "meeting_10",
    name: "10-Person Boardroom",
    description: "Large private boardroom with 10 seats",
    widthTiles: 9,
    heightTiles: 7,
    isPrivate: true,
    spaceType: "meeting_large",
    accent: "#1d4ed8",
    floorTileKey: "FLOOR_MEETING_WARM",
    hasWalls: true,
    furniture: [
      { catalogId: "table_conference", dx: 3, dy: 2, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 2, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 3, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 4, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 5, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_wood", dx: 2, dy: 4, rotation: "up", color: "oak" },
      { catalogId: "chair_wood", dx: 3, dy: 4, rotation: "up", color: "oak" },
      { catalogId: "chair_wood", dx: 4, dy: 4, rotation: "up", color: "oak" },
      { catalogId: "chair_wood", dx: 5, dy: 4, rotation: "up", color: "oak" },
      { catalogId: "chair_wood", dx: 1, dy: 2, rotation: "right", color: "oak" },
      { catalogId: "chair_wood", dx: 6, dy: 2, rotation: "left", color: "oak" },
    ],
  },
  {
    id: "focus_room",
    name: "Focus Room",
    description: "Quiet enclosed room (no proximity audio)",
    widthTiles: 6,
    heightTiles: 5,
    isPrivate: true,
    spaceType: "focus",
    accent: "#14b8a6",
    floorTileKey: "FLOOR_FOCUS",
    hasWalls: true,
    furniture: [
      { catalogId: "desk_dual_monitor", dx: 1, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_swivel", dx: 1, dy: 2, rotation: "up", color: "charcoal" },
      { catalogId: "desk_dual_monitor", dx: 4, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_swivel", dx: 4, dy: 2, rotation: "up", color: "charcoal" },
    ],
  },
  {
    id: "lounge_pod",
    name: "Lounge Pod",
    description: "Open social corner with sofa, table & plant",
    widthTiles: 6,
    heightTiles: 5,
    isPrivate: false,
    spaceType: "lounge",
    accent: "#c26a3d",
    floorTileKey: "RUG_RUST_MM",
    hasWalls: false,
    furniture: [
      { catalogId: "sofa_3seat", dx: 1, dy: 1, rotation: "down", color: "sage" },
      { catalogId: "table_round", dx: 2, dy: 3, rotation: "down", color: "oak" },
      { catalogId: "plant_tall", dx: 4, dy: 1, rotation: "down", color: "default" },
    ],
  },
  {
    id: "team_pod",
    name: "Team Pod",
    description: "3-seat workstation cluster for a small squad",
    widthTiles: 6,
    heightTiles: 5,
    isPrivate: false,
    spaceType: "team",
    accent: "#6366f1",
    floorTileKey: "FLOOR_SLATE_A",
    hasWalls: false,
    furniture: [
      { catalogId: "desk_team_cluster", dx: 1, dy: 1, rotation: "down", color: "oak" },
      { catalogId: "chair_swivel", dx: 1, dy: 2, rotation: "up", color: "charcoal" },
      { catalogId: "chair_swivel", dx: 2, dy: 2, rotation: "up", color: "charcoal" },
      { catalogId: "chair_swivel", dx: 3, dy: 2, rotation: "up", color: "charcoal" },
      { catalogId: "plant_medium", dx: 4, dy: 1, rotation: "down", color: "default" },
    ],
  },
];

export function getRoomPrefab(id: string): RoomPrefabSpec | undefined {
  return ROOM_PREFABS.find((p) => p.id === id);
}

/** Upserts a tile patch by `(layer, tx, ty)` so drafts stay compact. */
export function upsertTilePatch(patches: TilePatch[], next: TilePatch): TilePatch[] {
  const filtered = patches.filter(
    (p) => !(p.layer === next.layer && p.tx === next.tx && p.ty === next.ty),
  );
  return [...filtered, next];
}

/**
 * Stamps a full room prefab (flooring, optional glass walls + 2-tile door, private audio room,
 * and starter furniture/seats) into a FloorData draft at `(tx, ty)`.
 */
export function stampRoomPrefab(
  draft: FloorData,
  prefabId: string,
  tx: number,
  ty: number,
  customName?: string,
): FloorData {
  const spec = getRoomPrefab(prefabId);
  if (!spec) return draft;

  const uid = `rm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const areaId = spec.isPrivate ? uid : "open";
  const floorGid = (TILE_INDEX[spec.floorTileKey] ?? 0) + 1;
  const glassHGid = (TILE_INDEX.GLASS_H ?? 0) + 1;
  const glassVGid = (TILE_INDEX.GLASS_V ?? 0) + 1;

  let tilePatches = [...draft.tilePatches];
  const doorOffsetX = Math.floor((spec.widthTiles - 2) / 2);

  for (let dy = 0; dy < spec.heightTiles; dy++) {
    for (let dx = 0; dx < spec.widthTiles; dx++) {
      const cx = tx + dx;
      const cy = ty + dy;
      tilePatches = upsertTilePatch(tilePatches, { tx: cx, ty: cy, layer: "floor", gid: floorGid });
      // Clear any underlying template furniture or chairs inside the prefab footprint
      tilePatches = upsertTilePatch(tilePatches, { tx: cx, ty: cy, layer: "furniture", gid: 0 });
      tilePatches = upsertTilePatch(tilePatches, { tx: cx, ty: cy, layer: "chairs", gid: 0 });

      if (spec.hasWalls) {
        const onTop = dy === 0;
        const onBottom = dy === spec.heightTiles - 1;
        const onLeft = dx === 0;
        const onRight = dx === spec.widthTiles - 1;
        const isDoor = onBottom && (dx === doorOffsetX || dx === doorOffsetX + 1);
        if (isDoor) {
          tilePatches = upsertTilePatch(tilePatches, { tx: cx, ty: cy, layer: "walls", gid: 0 });
        } else if (onTop || onBottom) {
          tilePatches = upsertTilePatch(tilePatches, {
            tx: cx,
            ty: cy,
            layer: "walls",
            gid: glassHGid,
          });
        } else if (onLeft || onRight) {
          tilePatches = upsertTilePatch(tilePatches, {
            tx: cx,
            ty: cy,
            layer: "walls",
            gid: glassVGid,
          });
        } else {
          // Clear any stray wall inside the room
          tilePatches = upsertTilePatch(tilePatches, { tx: cx, ty: cy, layer: "walls", gid: 0 });
        }
      }
    }
  }

  const newFurniture: PlacedObject[] = spec.furniture.map((f, idx) => ({
    id: `${uid}_f${idx}`,
    catalogId: f.catalogId,
    tx: tx + f.dx,
    ty: ty + f.dy,
    rotation: f.rotation,
    color: f.color,
  }));

  const addedRooms = [...draft.addedRooms];
  const addedDoors = [...draft.addedDoors];

  if (spec.isPrivate) {
    addedRooms.push({
      id: uid,
      name: customName?.trim() || spec.name,
      areaId,
      isPrivate: true,
      spaceType: spec.spaceType,
      accent: spec.accent,
      x: tx * TILE_SIZE,
      y: ty * TILE_SIZE,
      width: spec.widthTiles * TILE_SIZE,
      height: spec.heightTiles * TILE_SIZE,
    });
    addedDoors.push({
      name: `${customName?.trim() || spec.name} Door`,
      areaId,
      x: (tx + doorOffsetX) * TILE_SIZE,
      y: (ty + spec.heightTiles - 1) * TILE_SIZE,
      width: 2 * TILE_SIZE,
      height: TILE_SIZE,
    });
  }

  return {
    ...draft,
    tilePatches,
    placedObjects: [...draft.placedObjects, ...newFurniture],
    addedRooms,
    addedDoors,
  };
}
