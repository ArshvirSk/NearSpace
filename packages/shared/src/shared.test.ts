import { describe, expect, it } from "vitest";
import {
  CONNECT_RADIUS,
  DISCONNECT_RADIUS,
  CHAT_MAX_LENGTH,
  chatMessageSchema,
  moveMessageSchema,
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
