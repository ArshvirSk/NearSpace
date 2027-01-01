import officeJson from "./map/office-v2.json";
import studioJson from "./map/studio.json";
import campusJson from "./map/campus.json";
import { PLAYER_HALF_SIZE, TILE_SIZE } from "./constants";
import type { TemplateId } from "./protocol";

export interface Vec2 {
  x: number;
  y: number;
}

/** The subset of the Tiled JSON format we read. The raw file is also given to Phaser. */
export interface TiledMapJson {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: TiledLayer[];
}
type TiledLayer =
  | { type: "tilelayer"; name: string; data: number[] }
  | { type: "objectgroup"; name: string; objects: TiledObject[] };
interface TiledObject {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  point?: boolean;
  properties?: { name: string; value: string | boolean | number }[];
}

export interface AreaRect {
  name: string;
  /** "open" or a private room id such as "room-a". */
  areaId: string;
  isPrivate: boolean;
  spaceType?: string;
  accent?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DoorRect {
  name: string;
  areaId: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OfficeMap {
  tilesWide: number;
  tilesHigh: number;
  widthPx: number;
  heightPx: number;
  /** 1 where a wall or furniture tile blocks movement. Index = ty * tilesWide + tx. */
  blocked: Uint8Array;
  areas: AreaRect[];
  doors: DoorRect[];
  spawn: Vec2;
}

/** Layers whose non-empty tiles block movement. */
const BLOCKING_LAYERS = new Set(["walls", "furniture"]);

export function parseOfficeMap(json: TiledMapJson): OfficeMap {
  if (json.tilewidth !== TILE_SIZE || json.tileheight !== TILE_SIZE) {
    throw new Error(`map tiles must be ${TILE_SIZE}px`);
  }
  const blocked = new Uint8Array(json.width * json.height);
  const areas: AreaRect[] = [];
  const doors: DoorRect[] = [];
  let spawn: Vec2 | undefined;

  for (const layer of json.layers) {
    if (layer.type === "tilelayer" && BLOCKING_LAYERS.has(layer.name)) {
      layer.data.forEach((gid, i) => {
        if (gid !== 0) blocked[i] = 1;
      });
    } else if (layer.type === "objectgroup" && layer.name === "areas") {
      for (const o of layer.objects) {
        const prop = (n: string) => o.properties?.find((p) => p.name === n)?.value;
        const spaceType = prop("spaceType");
        const accent = prop("accent");
        areas.push({
          name: o.name,
          areaId: String(prop("areaId") ?? "open"),
          isPrivate: prop("private") === true,
          ...(typeof spaceType === "string" ? { spaceType } : {}),
          ...(typeof accent === "string" ? { accent } : {}),
          x: o.x,
          y: o.y,
          width: o.width,
          height: o.height,
        });
      }
    } else if (layer.type === "objectgroup" && layer.name === "doors") {
      for (const o of layer.objects) {
        const prop = (n: string) => o.properties?.find((p) => p.name === n)?.value;
        doors.push({
          name: o.name,
          areaId: String(prop("areaId") ?? ""),
          x: o.x,
          y: o.y,
          width: o.width,
          height: o.height,
        });
      }
    } else if (layer.type === "objectgroup" && layer.name === "spawn") {
      const p = layer.objects.find((o) => o.name === "spawn");
      if (p) spawn = { x: p.x, y: p.y };
    }
  }
  if (!spawn) throw new Error("map has no spawn point");
  return {
    tilesWide: json.width,
    tilesHigh: json.height,
    widthPx: json.width * TILE_SIZE,
    heightPx: json.height * TILE_SIZE,
    blocked,
    areas,
    doors,
    spawn,
  };
}

/** The raw Tiled JSON (given to Phaser) and its parsed form (used for rules). One file, two views. */
export const officeMapJson = officeJson as unknown as TiledMapJson;
export const officeMap: OfficeMap = parseOfficeMap(officeMapJson);

export const studioMapJson = studioJson as unknown as TiledMapJson;
export const studioMap: OfficeMap = parseOfficeMap(studioMapJson);

export const campusMapJson = campusJson as unknown as TiledMapJson;
export const campusMap: OfficeMap = parseOfficeMap(campusMapJson);

export function getMapJsonForTemplate(templateId: TemplateId): TiledMapJson {
  if (templateId === "studio") return studioMapJson;
  if (templateId === "campus") return campusMapJson;
  return officeMapJson;
}

export function getMapForTemplate(templateId: TemplateId): OfficeMap {
  if (templateId === "studio") return studioMap;
  if (templateId === "campus") return campusMap;
  return officeMap;
}

export function isTileBlocked(map: OfficeMap, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= map.tilesWide || ty >= map.tilesHigh) return true;
  return map.blocked[ty * map.tilesWide + tx] === 1;
}

/** True if the avatar box centred on (x, y) overlaps a blocked tile or leaves the map. */
export function isBoxBlocked(map: OfficeMap, x: number, y: number, shrink = 0): boolean {
  const h = PLAYER_HALF_SIZE - shrink;
  const x0 = Math.floor((x - h) / TILE_SIZE);
  const x1 = Math.floor((x + h - 1e-6) / TILE_SIZE);
  const y0 = Math.floor((y - h) / TILE_SIZE);
  const y1 = Math.floor((y + h - 1e-6) / TILE_SIZE);
  for (let ty = y0; ty <= y1; ty++)
    for (let tx = x0; tx <= x1; tx++) if (isTileBlocked(map, tx, ty)) return true;
  return false;
}

/** "open" for the open floor, or the id of the private room containing the point. */
export function areaAt(map: OfficeMap, x: number, y: number): string {
  for (const a of map.areas) {
    if (a.isPrivate && x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height) {
      return a.areaId;
    }
  }
  return "open";
}

/** Display name of the zone at a point (for the HUD). Falls back to "Open floor". */
export function zoneNameAt(map: OfficeMap, x: number, y: number): string {
  for (const a of map.areas) {
    if (x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height) return a.name;
  }
  return "Open floor";
}
