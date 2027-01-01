import { z } from "zod";
import tilesV2 from "../../../assets/maps/tiles.json";
import { getCatalogItem } from "./catalog";
import { TILE_SIZE } from "./constants";
import {
  getMapForTemplate,
  getMapJsonForTemplate,
  parseOfficeMap,
  type AreaRect,
  type DoorRect,
  type MapObjectDef,
  type OfficeMap,
  type SeatDef,
  type TiledMapJson,
} from "./map";
import { OBJECT_SPECS } from "./objects";
import { directionSchema, templateIdSchema, type TemplateId } from "./protocol";

const TILE_INDEX = tilesV2.index as Record<string, number>;

export const placedObjectSchema = z.object({
  id: z.string().min(1).max(64),
  catalogId: z.string().min(1).max(48),
  tx: z.number().int().min(0).max(128),
  ty: z.number().int().min(0).max(128),
  rotation: directionSchema.default("down"),
  color: z.string().min(1).max(32).default("default"),
  settings: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
export type PlacedObject = z.infer<typeof placedObjectSchema>;

export const floorRoomSchema = z.object({
  id: z.string().min(1).max(48),
  name: z.string().min(1).max(48),
  areaId: z.string().min(1).max(48),
  isPrivate: z.boolean(),
  spaceType: z.string().max(32).optional(),
  accent: z.string().max(16).optional(),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().min(TILE_SIZE),
  height: z.number().int().min(TILE_SIZE),
});
export type FloorRoomDef = z.infer<typeof floorRoomSchema>;

export const floorDoorSchema = z.object({
  name: z.string().min(1).max(48),
  areaId: z.string().min(1).max(48),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().min(TILE_SIZE),
  height: z.number().int().min(TILE_SIZE),
});
export type FloorDoorDef = z.infer<typeof floorDoorSchema>;

export const tilePatchSchema = z.object({
  tx: z.number().int().min(0).max(128),
  ty: z.number().int().min(0).max(128),
  layer: z.enum(["floor", "decor", "walls", "furniture", "chairs"]),
  gid: z.number().int().min(0).max(1024),
});
export type TilePatch = z.infer<typeof tilePatchSchema>;

/**
 * Compact, JSON-serializable office floor document.
 * Starts from a base template (for zero visible change and compact storage),
 * plus optional tile patches, custom rooms/doors, spawn override, and placed catalog objects.
 * Both client and server compile this exact structure into the same `OfficeMap` and `TiledMapJson`.
 */
export const floorDataSchema = z.object({
  version: z.literal(1).default(1),
  templateId: templateIdSchema,
  spawnOverride: z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
    })
    .optional(),
  tilePatches: z.array(tilePatchSchema).max(4096).default([]),
  removedObjectIds: z.array(z.string().min(1).max(64)).max(512).default([]),
  removedSeatIds: z.array(z.string().min(1).max(64)).max(512).default([]),
  placedObjects: z.array(placedObjectSchema).max(512).default([]),
  addedRooms: z.array(floorRoomSchema).max(32).default([]),
  addedDoors: z.array(floorDoorSchema).max(64).default([]),
});
export type FloorData = z.infer<typeof floorDataSchema>;

export const floorPublishSchema = z.object({
  floorData: floorDataSchema,
});
export type FloorPublishMessage = z.infer<typeof floorPublishSchema>;

/** Converts any built-in template into its canonical initial FloorData with zero visible change. */
export function floorDataFromTemplate(templateId: TemplateId): FloorData {
  return {
    version: 1,
    templateId,
    tilePatches: [],
    removedObjectIds: [],
    removedSeatIds: [],
    placedObjects: [],
    addedRooms: [],
    addedDoors: [],
  };
}

export interface CompiledFloor {
  map: OfficeMap;
  tiledJson: TiledMapJson;
}

const templateCompiledCache = new Map<TemplateId, CompiledFloor>();

function cloneTiledJson(src: TiledMapJson): TiledMapJson {
  return {
    ...src,
    layers: src.layers.map((layer) =>
      layer.type === "tilelayer"
        ? { ...layer, data: [...layer.data] }
        : { ...layer, objects: layer.objects.map((o) => ({ ...o })) },
    ),
  };
}

function getTileLayerData(json: TiledMapJson, name: string): number[] | null {
  for (const l of json.layers) {
    if (l.type === "tilelayer" && l.name === name) return l.data;
  }
  return null;
}

/**
 * Compiles a `FloorData` document into BOTH:
 *  - `map`: server & client authoritative `OfficeMap` (collisions, areas, doors, seats, objects, spawn)
 *  - `tiledJson`: Phaser-renderable `TiledMapJson`
 *
 * Guarantee: an unmodified `floorDataFromTemplate(t)` compiles to the exact same collisions,
 * seats, areas, doors, objects, and spawn as the original template map.
 */
export function compileFloorData(data: FloorData): CompiledFloor {
  const isCleanTemplate =
    !data.spawnOverride &&
    data.tilePatches.length === 0 &&
    data.removedObjectIds.length === 0 &&
    data.removedSeatIds.length === 0 &&
    data.placedObjects.length === 0 &&
    data.addedRooms.length === 0 &&
    data.addedDoors.length === 0;

  if (isCleanTemplate) {
    const cached = templateCompiledCache.get(data.templateId);
    if (cached) return cached;
    const baseJson = getMapJsonForTemplate(data.templateId);
    const compiled: CompiledFloor = {
      map: getMapForTemplate(data.templateId),
      tiledJson: baseJson,
    };
    templateCompiledCache.set(data.templateId, compiled);
    return compiled;
  }

  const baseJson = getMapJsonForTemplate(data.templateId);
  const tiledJson = cloneTiledJson(baseJson);
  const W = tiledJson.width;
  const H = tiledJson.height;

  const layers: Record<TilePatch["layer"], number[] | null> = {
    floor: getTileLayerData(tiledJson, "floor"),
    decor: getTileLayerData(tiledJson, "decor"),
    walls: getTileLayerData(tiledJson, "walls"),
    furniture: getTileLayerData(tiledJson, "furniture"),
    chairs: getTileLayerData(tiledJson, "chairs"),
  };

  // 1. Apply raw tile patches (flooring, walls, rugs, erased tiles)
  for (const patch of data.tilePatches) {
    if (patch.tx < 0 || patch.ty < 0 || patch.tx >= W || patch.ty >= H) continue;
    const arr = layers[patch.layer];
    if (arr) arr[patch.ty * W + patch.tx] = patch.gid;
  }

  // 2. Stamp placed catalog items into tile layers + collect their seats, objects, and extra collisions
  const extraBlockedTiles: [number, number][] = [];
  const placedSeats: SeatDef[] = [];
  const placedObjects: MapObjectDef[] = [];

  for (const placed of data.placedObjects) {
    const item = getCatalogItem(placed.catalogId);
    if (!item) continue;
    const validRot = item.rotations.includes(placed.rotation)
      ? placed.rotation
      : (item.rotations[0] ?? "down");
    const validColor = item.colors.some((c) => c.id === placed.color)
      ? placed.color
      : (item.colors[0]?.id ?? "default");

    const keys = item.tileKeys(validRot, validColor);
    if (item.layer !== "object" && keys.length > 0) {
      const targetLayer = layers[item.layer];
      if (targetLayer) {
        for (let dy = 0; dy < item.heightTiles; dy++) {
          for (let dx = 0; dx < item.widthTiles; dx++) {
            const tx = placed.tx + dx;
            const ty = placed.ty + dy;
            if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
            const key = keys[dy * item.widthTiles + dx];
            if (!key) continue;
            const idx = TILE_INDEX[key];
            if (idx !== undefined) {
              targetLayer[ty * W + tx] = idx + 1;
            }
          }
        }
      }
    }

    if (item.collides) {
      for (let dy = 0; dy < item.heightTiles; dy++) {
        for (let dx = 0; dx < item.widthTiles; dx++) {
          const tx = placed.tx + dx;
          const ty = placed.ty + dy;
          if (tx >= 0 && ty >= 0 && tx < W && ty < H) {
            extraBlockedTiles.push([tx, ty]);
          }
        }
      }
    }

    // Generate working seats from catalog item (e.g. chairs & sofas)
    if (item.seats) {
      const specs = item.seats(validRot);
      specs.forEach((s, si) => {
        const stx = placed.tx + s.dx;
        const sty = placed.ty + s.dy;
        if (stx < 0 || sty < 0 || stx >= W || sty >= H) return;
        const atx = Math.max(0, Math.min(W - 1, placed.tx + s.approachDx));
        const aty = Math.max(0, Math.min(H - 1, placed.ty + s.approachDy));
        placedSeats.push({
          id: specs.length === 1 ? `seat-${placed.id}` : `seat-${placed.id}-${si}`,
          x: Math.round((stx + 0.5) * TILE_SIZE),
          y: Math.round((sty + 0.5) * TILE_SIZE),
          approachX: Math.round((atx + 0.5) * TILE_SIZE),
          approachY: Math.round((aty + 0.5) * TILE_SIZE),
          facing: s.facing,
          kind: s.kind,
          deskTx: s.deskDx !== undefined ? stx + s.deskDx : undefined,
          deskTy: s.deskDy !== undefined ? sty + s.deskDy : undefined,
        });
      });
    }

    // Generate working interactive object from catalog item (e.g. lamp, coffee machine, arcade)
    if (item.interaction) {
      const inter = item.interaction;
      const ox = Math.round((placed.tx + (inter.dx ?? item.widthTiles / 2)) * TILE_SIZE);
      const oy = Math.round((placed.ty + (inter.dy ?? item.heightTiles / 2)) * TILE_SIZE);
      const ax = Math.round((placed.tx + (inter.approachDx ?? item.widthTiles / 2)) * TILE_SIZE);
      const ay = Math.round((placed.ty + (inter.approachDy ?? item.heightTiles + 0.5)) * TILE_SIZE);
      const spec = OBJECT_SPECS[inter.kind];
      const customLabel =
        typeof placed.settings?.label === "string" && placed.settings.label.trim()
          ? placed.settings.label.trim()
          : inter.label;
      placedObjects.push({
        id: `obj-${placed.id}`,
        kind: inter.kind,
        label: customLabel,
        x: ox,
        y: oy,
        approachX: Math.max(TILE_SIZE, Math.min((W - 1) * TILE_SIZE, ax)),
        approachY: Math.max(TILE_SIZE, Math.min((H - 1) * TILE_SIZE, ay)),
        singleUser: spec.singleUser,
      });
    }
  }

  // 3. Parse compiled Tiled JSON into OfficeMap, then merge removals, extra collisions, rooms, doors, seats, objects
  const parsed = parseOfficeMap(tiledJson);

  for (const [tx, ty] of extraBlockedTiles) {
    parsed.blocked[ty * W + tx] = 1;
  }

  const removedSeats = new Set(data.removedSeatIds);
  const removedObjects = new Set(data.removedObjectIds);
  const clearedChairTiles = new Set(
    data.tilePatches
      .filter((p) => p.layer === "chairs" && p.gid === 0)
      .map((p) => `${p.tx},${p.ty}`),
  );

  const seats: SeatDef[] = [
    ...parsed.seats.filter(
      (s) =>
        !removedSeats.has(s.id) &&
        !clearedChairTiles.has(`${Math.floor(s.x / TILE_SIZE)},${Math.floor(s.y / TILE_SIZE)}`),
    ),
    ...placedSeats,
  ];
  const objects: MapObjectDef[] = [
    ...parsed.objects.filter((o) => !removedObjects.has(o.id)),
    ...placedObjects,
  ];

  const areas: AreaRect[] = [
    ...parsed.areas,
    ...data.addedRooms.map((r) => ({
      name: r.name,
      areaId: r.areaId,
      isPrivate: r.isPrivate,
      spaceType: r.spaceType,
      accent: r.accent,
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
    })),
  ];

  const doors: DoorRect[] = [
    ...parsed.doors,
    ...data.addedDoors.map((d) => ({
      name: d.name,
      areaId: d.areaId,
      x: d.x,
      y: d.y,
      width: d.width,
      height: d.height,
    })),
  ];

  const spawn = data.spawnOverride
    ? { x: Math.round(data.spawnOverride.x), y: Math.round(data.spawnOverride.y) }
    : parsed.spawn;

  return {
    map: {
      ...parsed,
      areas,
      doors,
      seats,
      objects,
      spawn,
    },
    tiledJson,
  };
}

/**
 * Validates a candidate FloorData draft before publishing.
 * Blocks publishing if the office entry/spawn point is blocked or out of bounds.
 */
export function validateFloorDraft(
  data: FloorData,
): { ok: true; compiled: CompiledFloor } | { ok: false; error: string } {
  const compiled = compileFloorData(data);
  const { map } = compiled;
  const tx = Math.floor(map.spawn.x / TILE_SIZE);
  const ty = Math.floor(map.spawn.y / TILE_SIZE);
  if (tx < 0 || ty < 0 || tx >= map.tilesWide || ty >= map.tilesHigh) {
    return { ok: false, error: "Office entry point is outside the map." };
  }
  if (map.blocked[ty * map.tilesWide + tx] === 1) {
    return { ok: false, error: "Can't publish: something is blocking the office entry point." };
  }
  for (const room of data.addedRooms) {
    if (!room.isPrivate) continue;
    const hasDoor = data.addedDoors.some((d) => d.areaId === room.areaId);
    if (!hasDoor) {
      return { ok: false, error: `Can't publish: "${room.name}" has no door.` };
    }
  }
  return { ok: true, compiled };
}
