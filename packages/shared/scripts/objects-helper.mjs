// Generates the Tiled `objects` objectgroup layer from the map's furniture, walls, and areas.
// Every interactive object (coffee machine, whiteboard, floor lamp, office pet, etc.) is
// defined as data in the Tiled map JSON.

export function buildObjectsObjectGroup({
  W,
  H,
  T,
  IDX,
  furniture,
  walls,
  areas,
  petTile,
  extras = [],
  nextIdStart = 500,
}) {
  const at = (x, y) => y * W + x;
  const isBlockedTile = (x, y) =>
    x < 0 ||
    y < 0 ||
    x >= W ||
    y >= H ||
    (walls[at(x, y)] ?? 0) > 0 ||
    (furniture[at(x, y)] ?? 0) > 0;

  const findApproach = (tx, ty) => {
    for (const [dx, dy] of [
      [0, 1],
      [0, -1],
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 1],
    ]) {
      if (!isBlockedTile(tx + dx, ty + dy)) {
        return { x: Math.round((tx + dx + 0.5) * T), y: Math.round((ty + dy + 0.5) * T) };
      }
    }
    return { x: Math.round((tx + 0.5) * T), y: Math.round((ty + 1.5) * T) };
  };

  const objects = [];
  let nextId = nextIdStart;

  const pushObj = (id, kind, label, x, y, approach) => {
    objects.push({
      id: nextId++,
      name: id,
      type: "interactive",
      x,
      y,
      width: 0,
      height: 0,
      point: true,
      rotation: 0,
      visible: true,
      properties: [
        { name: "objectId", type: "string", value: id },
        { name: "kind", type: "string", value: kind },
        { name: "label", type: "string", value: label },
        { name: "approachX", type: "int", value: approach.x },
        { name: "approachY", type: "int", value: approach.y },
      ],
    });
  };

  const coffeeGid = IDX.COUNTER_COFFEE + 1;
  const lampGid = IDX.LAMP_STAND + 1;
  const wbLGid = IDX.WALL_WHITEBOARD_L + 1;
  const waterGid = IDX.PROP_WATER_COOLER + 1;
  const snackGid = IDX.COUNTER_PLATES + 1;

  for (let ty = 0; ty < H; ty++) {
    for (let tx = 0; tx < W; tx++) {
      const fg = furniture[at(tx, ty)] ?? 0;
      const wg = walls[at(tx, ty)] ?? 0;

      if (fg === coffeeGid) {
        pushObj(
          `coffee-${tx}-${ty}`,
          "coffee_machine",
          "Espresso machine",
          (tx + 0.5) * T,
          (ty + 0.5) * T,
          findApproach(tx, ty),
        );
      } else if (fg === lampGid) {
        pushObj(
          `lamp-${tx}-${ty}`,
          "lamp",
          "Floor lamp",
          (tx + 0.5) * T,
          (ty + 0.5) * T,
          findApproach(tx, ty),
        );
      } else if (fg === waterGid) {
        pushObj(
          `water-${tx}-${ty}`,
          "water_cooler",
          "Water cooler",
          (tx + 0.5) * T,
          (ty + 0.5) * T,
          findApproach(tx, ty),
        );
      } else if (fg === snackGid) {
        pushObj(
          `snack-${tx}-${ty}`,
          "snack_shelf",
          "Snack counter",
          (tx + 0.5) * T,
          (ty + 0.5) * T,
          findApproach(tx, ty),
        );
      }

      if (wg === wbLGid) {
        // Whiteboard spans 2 tiles (tx, tx+1) on the north wall
        const area = areas.find(
          (a) =>
            (tx + 1) * T >= a.x &&
            (tx + 1) * T <= a.x + a.width &&
            (ty + 1.5) * T >= a.y &&
            (ty + 1.5) * T <= a.y + a.height,
        );
        const label = area ? `${area.name} Whiteboard` : "Whiteboard";
        pushObj(`whiteboard-${tx}-${ty}`, "whiteboard", label, (tx + 1) * T, (ty + 0.75) * T, {
          x: Math.round((tx + 1) * T),
          y: Math.round((ty + 1.8) * T),
        });
      }
    }
  }

  // Office pet (wanders around the central lounge / atrium)
  if (petTile) {
    const px = Math.round((petTile.tx + 0.5) * T);
    const py = Math.round((petTile.ty + 0.5) * T);
    pushObj("pet-mochi", "pet", "Mochi (Office Cat)", px, py, { x: px, y: py });
  }

  // Extra Phase D interactive objects (TV, Speaker, Arcade, Celebration Gong)
  for (const ex of extras) {
    const px = Math.round((ex.tx + 0.5) * T);
    const py = Math.round((ex.ty + 0.5) * T);
    const app = ex.approach
      ? { x: Math.round((ex.approach.tx + 0.5) * T), y: Math.round((ex.approach.ty + 0.5) * T) }
      : findApproach(ex.tx, ex.ty);
    pushObj(ex.id, ex.kind, ex.label, px, py, app);
  }

  return {
    id: 10,
    name: "objects",
    type: "objectgroup",
    draworder: "topdown",
    opacity: 1,
    visible: true,
    x: 0,
    y: 0,
    objects,
  };
}
