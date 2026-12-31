import { describe, expect, it } from "vitest";
import {
  CONNECT_RADIUS,
  DISCONNECT_RADIUS,
  CHAT_MAX_LENGTH,
  chatMessageSchema,
  generateInviteCode,
  inviteCodeSchema,
  moveMessageSchema,
  ownerRemoveSchema,
  statusMessageSchema,
} from "./index";

describe("constants", () => {
  it("keeps hysteresis: disconnect radius is larger than connect radius", () => {
    expect(DISCONNECT_RADIUS).toBeGreaterThan(CONNECT_RADIUS);
  });
});

describe("moveMessageSchema", () => {
  it("accepts a valid move", () => {
    const r = moveMessageSchema.safeParse({
      seq: 1,
      epoch: 0,
      x: 10,
      y: 20,
      direction: "up",
      moving: true,
    });
    expect(r.success).toBe(true);
  });
  it("rejects NaN/Infinity and bad direction", () => {
    expect(
      moveMessageSchema.safeParse({ seq: 1, epoch: 0, x: NaN, y: 0, direction: "up", moving: true })
        .success,
    ).toBe(false);
    expect(
      moveMessageSchema.safeParse({
        seq: 1,
        epoch: 0,
        x: Infinity,
        y: 0,
        direction: "up",
        moving: true,
      }).success,
    ).toBe(false);
    expect(
      moveMessageSchema.safeParse({
        seq: 1,
        epoch: 0,
        x: 0,
        y: 0,
        direction: "north",
        moving: true,
      }).success,
    ).toBe(false);
  });
});

describe("chatMessageSchema", () => {
  it("rejects empty and over-long bodies", () => {
    expect(chatMessageSchema.safeParse({ scope: "office", body: "   " }).success).toBe(false);
    expect(
      chatMessageSchema.safeParse({ scope: "office", body: "a".repeat(CHAT_MAX_LENGTH + 1) })
        .success,
    ).toBe(false);
    expect(chatMessageSchema.safeParse({ scope: "area", body: "hi" }).success).toBe(true);
  });
});

describe("phase 4 schemas", () => {
  it("validates status, ownerRemove and invite codes", () => {
    expect(statusMessageSchema.safeParse({ status: "busy" }).success).toBe(true);
    expect(statusMessageSchema.safeParse({ status: "invisible" }).success).toBe(false);
    expect(ownerRemoveSchema.safeParse({ sessionId: "abc123" }).success).toBe(true);
    expect(ownerRemoveSchema.safeParse({ sessionId: "" }).success).toBe(false);
    expect(inviteCodeSchema.safeParse("demo").success).toBe(true);
    expect(inviteCodeSchema.safeParse("bad code!").success).toBe(false);
    expect(inviteCodeSchema.safeParse(generateInviteCode()).success).toBe(true);
  });
});
