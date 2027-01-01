import { describe, expect, it } from "vitest";
import {
  CATALOG_ITEMS,
  TILE_SIZE,
  compileFloorData,
  floorDataFromTemplate,
  floorDataSchema,
  getMapForTemplate,
  isTileBlocked,
  tilesV2,
  type TemplateId,
} from "./index";

const TILE_INDEX = tilesV2.index as Record<string, number>;

describe("v5 Phase A: catalog & FloorData", () => {
  it("every catalog item only references real tile keys for every exposed rotation and colour", () => {
    expect(CATALOG_ITEMS.length).toBeGreaterThanOrEqual(20);
    for (const item of CATALOG_ITEMS) {
      expect(item.rotations.length).toBeGreaterThan(0);
      expect(item.colors.length).toBeGreaterThan(0);
      for (const rot of item.rotations) {
        for (const color of item.colors) {
          const keys = item.tileKeys(rot, color.id);
          if (item.layer !== "object") {
            expect(keys.length).toBe(item.widthTiles * item.heightTiles);
            for (const key of keys) {
              expect(TILE_INDEX[key], `Missing tile key ${key} for ${item.id}`).toBeDefined();
            }
          }
        }
      }
    }
  });

  it.each<TemplateId>(["studio", "company", "campus"])(
    "converts template %s to FloorData and compiles with zero change to collisions, seats, objects, or areas",
    (templateId) => {
      const original = getMapForTemplate(templateId);
      const data = floorDataFromTemplate(templateId);
      const parsed = floorDataSchema.parse(data);
      const compiled = compileFloorData(parsed);

      expect(compiled.map.tilesWide).toBe(original.tilesWide);
      expect(compiled.map.tilesHigh).toBe(original.tilesHigh);
      expect(Array.from(compiled.map.blocked)).toEqual(Array.from(original.blocked));
      expect(compiled.map.seats).toEqual(original.seats);
      expect(compiled.map.objects).toEqual(original.objects);
      expect(compiled.map.areas).toEqual(original.areas);
      expect(compiled.map.doors).toEqual(original.doors);
      expect(compiled.map.spawn).toEqual(original.spawn);
    },
  );

  it("placing a chair creates a working seat; placing a table blocks movement; placing a lamp creates an interactive object", () => {
    const base = floorDataFromTemplate("studio");
    const edited = floorDataSchema.parse({
      ...base,
      placedObjects: [
        {
          id: "custom-chair-1",
          catalogId: "chair_swivel",
          tx: 12,
          ty: 11,
          rotation: "up",
          color: "charcoal",
        },
        {
          id: "custom-table-1",
          catalogId: "table_round",
          tx: 12,
          ty: 10,
          rotation: "down",
          color: "oak",
        },
        {
          id: "custom-sofa-1",
          catalogId: "sofa_3seat",
          tx: 8,
          ty: 10,
          rotation: "down",
          color: "sage",
        },
        {
          id: "custom-lamp-1",
          catalogId: "lamp_floor",
          tx: 16,
          ty: 11,
          rotation: "down",
          color: "brass",
        },
      ],
    });

    const { map, tiledJson } = compileFloorData(edited);

    // 1. Chair creates a working seat and does not block walking
    const chairSeat = map.seats.find((s) => s.id === "seat-custom-chair-1");
    expect(chairSeat).toBeDefined();
    expect(chairSeat?.facing).toBe("up");
    expect(chairSeat?.x).toBe(12 * TILE_SIZE + 16);
    expect(chairSeat?.y).toBe(11 * TILE_SIZE + 16);
    expect(isTileBlocked(map, 12, 11)).toBe(false);

    // 2. Round table blocks its tile on both collision grid and furniture tile layer
    expect(isTileBlocked(map, 12, 10)).toBe(true);
    const furnLayer = tiledJson.layers.find(
      (l) => l.type === "tilelayer" && l.name === "furniture",
    );
    expect(
      furnLayer && furnLayer.type === "tilelayer" && furnLayer.data[10 * map.tilesWide + 12],
    ).toBe(TILE_INDEX.ROUND_TABLE! + 1);

    // 3. 3-seat sofa creates 3 seats and blocks all 3 tiles
    const sofaSeats = map.seats.filter((s) => s.id.startsWith("seat-custom-sofa-1-"));
    expect(sofaSeats).toHaveLength(3);
    expect(isTileBlocked(map, 8, 10)).toBe(true);
    expect(isTileBlocked(map, 9, 10)).toBe(true);
    expect(isTileBlocked(map, 10, 10)).toBe(true);

    // 4. Floor lamp creates a working interactive object
    const lampObj = map.objects.find((o) => o.id === "obj-custom-lamp-1");
    expect(lampObj).toBeDefined();
    expect(lampObj?.kind).toBe("lamp");
  });
});
