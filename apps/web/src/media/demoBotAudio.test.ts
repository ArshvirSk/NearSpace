import { describe, expect, it } from "vitest";
import { computeDemoBotVolume } from "./demoBotAudio";

describe("computeDemoBotVolume", () => {
  it("connects within 160 px, holds up to 200 px, and disconnects beyond 200 px", () => {
    expect(computeDemoBotVolume(176, false, "open", "free")).toEqual({
      connected: false,
      volume: 0,
    });
    const inside = computeDemoBotVolume(140, false, "open", "free");
    expect(inside.connected).toBe(true);
    expect(inside.volume).toBeGreaterThan(0);
    expect(inside.volume).toBeLessThan(1);

    const hysteresis = computeDemoBotVolume(180, true, "open", "free");
    expect(hysteresis.connected).toBe(true);
    expect(hysteresis.volume).toBeGreaterThan(0);

    expect(computeDemoBotVolume(201, true, "open", "free")).toEqual({
      connected: false,
      volume: 0,
    });
  });

  it("reaches full volume within 40 px and silences in private rooms or when busy", () => {
    expect(computeDemoBotVolume(30, false, "open", "free")).toEqual({
      connected: true,
      volume: 1,
    });
    expect(computeDemoBotVolume(10, true, "room-a", "free")).toEqual({
      connected: false,
      volume: 0,
    });
    expect(computeDemoBotVolume(10, true, "open", "busy")).toEqual({
      connected: false,
      volume: 0,
    });
  });
});
