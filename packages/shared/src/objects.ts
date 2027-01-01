export type ObjectKind =
  | "coffee_machine"
  | "water_cooler"
  | "snack_shelf"
  | "whiteboard"
  | "lamp"
  | "pet"
  | "tv"
  | "speaker"
  | "arcade"
  | "gong";

export interface ObjectActionDef {
  id: string;
  label: string;
  hint?: string;
}

export interface ObjectKindSpec {
  kind: ObjectKind;
  defaultLabel: string;
  /** True when only one person may use this object at a time (server-enforced lock). */
  singleUser: boolean;
  /** Duration of the exclusive lock in ms when triggered (0 = instant/toggle). */
  lockDurationMs: number;
  /** Optional cooldown between uses in ms. */
  cooldownMs: number;
  /** Max interaction distance in px. */
  maxDistancePx: number;
  /** Default context menu / E-key actions. */
  actions: ObjectActionDef[];
}

/**
 * Single data-driven registry of interactive office objects.
 * Adding a new object kind requires zero new networking code — it uses `object:interact` + `OfficeState.objects`.
 */
export const OBJECT_SPECS: Record<ObjectKind, ObjectKindSpec> = {
  coffee_machine: {
    kind: "coffee_machine",
    defaultLabel: "Espresso machine",
    singleUser: true,
    lockDurationMs: 2200,
    cooldownMs: 2500,
    maxDistancePx: 92,
    actions: [{ id: "brew", label: "Make coffee", hint: "☕" }],
  },
  whiteboard: {
    kind: "whiteboard",
    defaultLabel: "Whiteboard",
    singleUser: false,
    lockDurationMs: 0,
    cooldownMs: 0,
    maxDistancePx: 140,
    actions: [{ id: "open", label: "Open whiteboard", hint: "📝" }],
  },
  lamp: {
    kind: "lamp",
    defaultLabel: "Floor lamp",
    singleUser: false,
    lockDurationMs: 0,
    cooldownMs: 200,
    maxDistancePx: 96,
    actions: [{ id: "toggle", label: "Toggle lamp", hint: "💡" }],
  },
  pet: {
    kind: "pet",
    defaultLabel: "Mochi (Office Cat)",
    singleUser: false,
    lockDurationMs: 0,
    cooldownMs: 1200,
    maxDistancePx: 96,
    actions: [{ id: "pet", label: "Pet Mochi", hint: "🐾" }],
  },
  water_cooler: {
    kind: "water_cooler",
    defaultLabel: "Water cooler",
    singleUser: true,
    lockDurationMs: 1800,
    cooldownMs: 2000,
    maxDistancePx: 92,
    actions: [{ id: "sip", label: "Take a sip", hint: "💧" }],
  },
  snack_shelf: {
    kind: "snack_shelf",
    defaultLabel: "Snack shelf",
    singleUser: true,
    lockDurationMs: 1600,
    cooldownMs: 2000,
    maxDistancePx: 92,
    actions: [{ id: "snack", label: "Grab a snack", hint: "🥐" }],
  },
  tv: {
    kind: "tv",
    defaultLabel: "Lounge TV",
    singleUser: false,
    lockDurationMs: 0,
    cooldownMs: 0,
    maxDistancePx: 140,
    actions: [{ id: "watch", label: "View screen share", hint: "📺" }],
  },
  speaker: {
    kind: "speaker",
    defaultLabel: "Office speaker",
    singleUser: false,
    lockDurationMs: 0,
    cooldownMs: 300,
    maxDistancePx: 100,
    actions: [{ id: "toggle", label: "Toggle music", hint: "🎵" }],
  },
  arcade: {
    kind: "arcade",
    defaultLabel: "Arcade corner",
    singleUser: false,
    lockDurationMs: 0,
    cooldownMs: 0,
    maxDistancePx: 100,
    actions: [{ id: "play", label: "Play mini-game", hint: "🕹️" }],
  },
  gong: {
    kind: "gong",
    defaultLabel: "Celebration gong",
    singleUser: true,
    lockDurationMs: 1500,
    cooldownMs: 10000,
    maxDistancePx: 100,
    actions: [{ id: "ring", label: "Ring gong!", hint: "🎉" }],
  },
};
