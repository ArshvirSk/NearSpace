// Generates the Tiled `seats` objectgroup layer from the map's chairs, furniture, and areas.
// Every chair and every sofa place becomes a first-class SeatDef in the Tiled map JSON.

export function buildSeatsObjectGroup({
  W,
  H,
  T,
  IDX,
  chairs,
  furniture,
  walls,
  areas,
  nextIdStart = 200,
}) {
  const at = (x, y) => y * W + x;
  const isBlockedTile = (x, y) =>
    x < 0 ||
    y < 0 ||
    x >= W ||
    y >= H ||
    (walls[at(x, y)] ?? 0) > 0 ||
    (furniture[at(x, y)] ?? 0) > 0;

  const chairFacing = new Map([
    [IDX.CHAIR_MOD_U + 1, { facing: "up", isDeskTile: true }],
    [IDX.CHAIR_MOD_D + 1, { facing: "down", isDeskTile: true }],
    [IDX.CHAIR_MOD_L + 1, { facing: "left", isDeskTile: true }],
    [IDX.CHAIR_MOD_R + 1, { facing: "right", isDeskTile: true }],
    [IDX.CHAIR_WOOD_U + 1, { facing: "up", isDeskTile: false }],
    [IDX.CHAIR_WOOD_D + 1, { facing: "down", isDeskTile: false }],
    [IDX.CHAIR_WOOD_L + 1, { facing: "left", isDeskTile: false }],
    [IDX.CHAIR_WOOD_R + 1, { facing: "right", isDeskTile: false }],
  ]);

  const sofaGids = new Set([
    IDX.SOFA_RUST_L + 1,
    IDX.SOFA_RUST_M + 1,
    IDX.SOFA_RUST_R + 1,
    IDX.SOFA_GREEN_L + 1,
    IDX.SOFA_GREEN_M + 1,
    IDX.SOFA_GREEN_R + 1,
  ]);

  const deskGids = new Set([
    IDX.DESK_L_MON + 1,
    IDX.DESK_M_LAPTOP + 1,
    IDX.DESK_R_NOTE + 1,
    IDX.DESK_DUAL_MON + 1,
    IDX.DESK_TABLET + 1,
    IDX.DESK_PLAIN_L + 1,
    IDX.DESK_PLAIN_M + 1,
    IDX.DESK_PLAIN_R + 1,
    IDX.DESK_FRONT_L + 1,
    IDX.DESK_FRONT_M + 1,
    IDX.DESK_FRONT_R + 1,
  ]);

  const areaForTile = (tx, ty) => {
    const px = (tx + 0.5) * T;
    const py = (ty + 0.5) * T;
    return areas.find((a) => px >= a.x && px < a.x + a.width && py >= a.y && py < a.y + a.height);
  };

  const propOf = (area, key) => area?.properties?.find((p) => p.name === key)?.value;

  const objects = [];
  let nextId = nextIdStart;

  // 1. Every chair tile -> seat
  for (let ty = 0; ty < H; ty++) {
    for (let tx = 0; tx < W; tx++) {
      const g = chairs[at(tx, ty)] ?? 0;
      const info = chairFacing.get(g);
      if (!info) continue;

      const area = areaForTile(tx, ty);
      const spaceType = propOf(area, "spaceType") ?? "open";
      const isPrivate = propOf(area, "private") === true;

      // Check adjacent tile in facing direction for a desk (to light monitor when typing)
      const dx = info.facing === "left" ? -1 : info.facing === "right" ? 1 : 0;
      const dy = info.facing === "up" ? -1 : info.facing === "down" ? 1 : 0;
      const frontGid = furniture[at(tx + dx, ty + dy)] ?? 0;
      const hasDesk = deskGids.has(frontGid);

      let kind = "lounge";
      if (isPrivate || spaceType === "meeting_small" || spaceType === "meeting_large") {
        kind = "meeting";
      } else if (hasDesk || info.isDeskTile) {
        kind = "desk";
      } else if (spaceType === "town_hall") {
        kind = "audience";
      } else if (spaceType === "cafeteria") {
        kind = "bistro";
      }

      const props = [
        { name: "seatId", type: "string", value: `chair-${tx}-${ty}` },
        { name: "facing", type: "string", value: info.facing },
        { name: "kind", type: "string", value: kind },
        { name: "approachX", type: "int", value: Math.round((tx + 0.5) * T) },
        { name: "approachY", type: "int", value: Math.round((ty + 0.5) * T) },
      ];
      if (hasDesk) {
        props.push(
          { name: "deskTx", type: "int", value: tx + dx },
          { name: "deskTy", type: "int", value: ty + dy },
        );
      }

      objects.push({
        id: nextId++,
        name: `chair-${tx}-${ty}`,
        type: "seat",
        x: (tx + 0.5) * T,
        y: (ty + 0.5) * T,
        width: 0,
        height: 0,
        point: true,
        rotation: 0,
        visible: true,
        properties: props,
      });
    }
  }

  // 2. Every sofa place -> seat (walks to the open tile in front of the sofa, sits ON the sofa)
  for (let ty = 0; ty < H; ty++) {
    for (let tx = 0; tx < W; tx++) {
      const g = furniture[at(tx, ty)] ?? 0;
      if (!sofaGids.has(g)) continue;

      // Determine whether the sofa faces south (open tile below) or north (open tile above)
      const southFree = !isBlockedTile(tx, ty + 1);
      const northFree = !isBlockedTile(tx, ty - 1);
      // Prefer facing toward a nearby round table if one is 2 tiles north or south
      const tableSouth =
        (furniture[at(tx, ty + 2)] ?? 0) === IDX.ROUND_TABLE + 1 ||
        (furniture[at(tx - 1, ty + 2)] ?? 0) === IDX.ROUND_TABLE + 1 ||
        (furniture[at(tx + 1, ty + 2)] ?? 0) === IDX.ROUND_TABLE + 1;
      const tableNorth =
        (furniture[at(tx, ty - 2)] ?? 0) === IDX.ROUND_TABLE + 1 ||
        (furniture[at(tx - 1, ty - 2)] ?? 0) === IDX.ROUND_TABLE + 1 ||
        (furniture[at(tx + 1, ty - 2)] ?? 0) === IDX.ROUND_TABLE + 1;

      let facing = "down";
      let appTx = tx;
      let appTy = ty + 1;
      if (tableNorth && northFree) {
        facing = "up";
        appTy = ty - 1;
      } else if (tableSouth && southFree) {
        facing = "down";
        appTy = ty + 1;
      } else if (southFree) {
        facing = "down";
        appTy = ty + 1;
      } else if (northFree) {
        facing = "up";
        appTy = ty - 1;
      } else {
        continue;
      }

      objects.push({
        id: nextId++,
        name: `sofa-${tx}-${ty}`,
        type: "seat",
        x: (tx + 0.5) * T,
        y: (ty + 0.5) * T,
        width: 0,
        height: 0,
        point: true,
        rotation: 0,
        visible: true,
        properties: [
          { name: "seatId", type: "string", value: `sofa-${tx}-${ty}` },
          { name: "facing", type: "string", value: facing },
          { name: "kind", type: "string", value: "sofa" },
          { name: "approachX", type: "int", value: Math.round((appTx + 0.5) * T) },
          { name: "approachY", type: "int", value: Math.round((appTy + 0.5) * T) },
        ],
      });
    }
  }

  return {
    id: 9,
    name: "seats",
    type: "objectgroup",
    draworder: "topdown",
    opacity: 1,
    visible: true,
    x: 0,
    y: 0,
    objects,
  };
}
