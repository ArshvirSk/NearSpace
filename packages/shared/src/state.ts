import { schema, t, type SchemaType } from "@colyseus/schema";

/** What every client can see about a person. Only the server writes it. */
export const PlayerState = schema(
  {
    userId: t.string().default(""),
    name: t.string().default(""),
    avatarId: t.number().default(0),
    x: t.number().default(0),
    y: t.number().default(0),
    direction: t.string().default("down"),
    moving: t.boolean().default(false),
    status: t.string().default("free"),
    areaId: t.string().default("open"),
    teamId: t.string().default(""),
    isOwner: t.boolean().default(false),
    isAdmin: t.boolean().default(false),
    isSpeaker: t.boolean().default(false),
    posture: t.string().default("stand"),
    seatId: t.string().default(""),
    heldItem: t.string().default(""),
    emote: t.string().default(""),
    emoteSeq: t.number().default(0),
    voiceLevel: t.number().default(0),
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

export const ObjectState = schema(
  {
    id: t.string().default(""),
    kind: t.string().default(""),
    toggled: t.boolean().default(true),
    lockedBy: t.string().default(""),
    lockedByName: t.string().default(""),
    note: t.string().default(""),
    x: t.number().default(0),
    y: t.number().default(0),
    mood: t.string().default("walk"),
    seq: t.number().default(0),
  },
  "ObjectState",
);
export type ObjectState = SchemaType<typeof ObjectState>;

export const OfficeState = schema(
  {
    players: t.map(PlayerState),
    /** Maps areaId ("open", "room-a", "room-b") -> sessionId of the active screen sharer. */
    shares: t.map("string"),
    /** Maps seatId -> sessionId of the occupant (claimed atomically on the server). */
    seats: t.map("string"),
    /** Data-driven interactive office objects (coffee, whiteboards, lamps, pet, etc.). */
    objects: t.map(ObjectState),
  },
  "OfficeState",
);
export type OfficeState = SchemaType<typeof OfficeState>;
