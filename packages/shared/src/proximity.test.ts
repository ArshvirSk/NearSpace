import { describe, expect, it } from "vitest";
import {
  CONNECT_RADIUS,
  DISCONNECT_RADIUS,
  FULL_VOLUME_RADIUS,
  MAX_VIDEO_TILES,
  RateLimiter,
  computeProximity,
  livekitRoomName,
  volumeForDistance,
} from "./index";

const peer = (id: string, x: number, y = 0, areaId = "open", status = "free") => ({
  id,
  userId: `u_${id}`,
  x,
  y,
  areaId,
  status,
});

describe("livekitRoomName", () => {
  it("builds separate deterministic room names per area", () => {
    const open = livekitRoomName("main", "open");
    const roomA = livekitRoomName("main", "room-a");
    expect(open).not.toBe(roomA);
    expect(livekitRoomName("main", "room-a")).toBe(roomA);
    expect(livekitRoomName("a b/c", "room-a")).toMatch(/^[a-zA-Z0-9_-]+$/);
  });
});

describe("volumeForDistance", () => {
  it("is 1 inside full-volume radius, 0 at disconnect radius, and fades monotonically", () => {
    expect(volumeForDistance(0)).toBe(1);
    expect(volumeForDistance(FULL_VOLUME_RADIUS)).toBe(1);
    expect(volumeForDistance(DISCONNECT_RADIUS)).toBe(0);
    expect(volumeForDistance(DISCONNECT_RADIUS + 50)).toBe(0);
    const mid1 = volumeForDistance(80);
    const mid2 = volumeForDistance(140);
    expect(mid1).toBeGreaterThan(mid2);
    expect(mid2).toBeGreaterThan(0);
    expect(mid1).toBeLessThan(1);
  });
});

describe("computeProximity", () => {
  const self = { id: "me", x: 0, y: 0, areaId: "open", status: "free" };

  it("applies hysteresis between 160 px and 200 px so edge oscillation does not flicker", () => {
    const at180 = [peer("a", 180)];
    // Not previously connected: 180 px is outside CONNECT_RADIUS (160).
    expect(computeProximity(self, at180, new Set()).connectedIds.has("a")).toBe(false);
    // Inside CONNECT_RADIUS: connects.
    expect(
      computeProximity(self, [peer("a", CONNECT_RADIUS)], new Set()).connectedIds.has("a"),
    ).toBe(true);
    // Already connected: stays connected at 180 and 200.
    expect(computeProximity(self, at180, new Set(["a"])).connectedIds.has("a")).toBe(true);
    expect(
      computeProximity(self, [peer("a", DISCONNECT_RADIUS)], new Set(["a"])).connectedIds.has("a"),
    ).toBe(true);
    // Beyond DISCONNECT_RADIUS (200): disconnects.
    expect(
      computeProximity(self, [peer("a", DISCONNECT_RADIUS + 1)], new Set(["a"])).connectedIds.has(
        "a",
      ),
    ).toBe(false);
  });

  it("caps video subscriptions to the 6 nearest connected peers while keeping audio", () => {
    const peers = Array.from({ length: 9 }, (_, i) => peer(`p${i}`, (i + 1) * 15));
    const res = computeProximity(self, peers, new Set());
    expect(res.peers).toHaveLength(9);
    const videos = res.peers.filter((p) => p.video);
    expect(videos).toHaveLength(MAX_VIDEO_TILES);
    expect(videos.map((p) => p.sessionId)).toEqual(["p0", "p1", "p2", "p3", "p4", "p5"]);
    expect(res.peers.every((p) => p.audio)).toBe(true);
  });

  it("blocks open-floor proximity when either person is busy", () => {
    expect(
      computeProximity(self, [peer("a", 20, 0, "open", "busy")], new Set(["a"])).peers,
    ).toEqual([]);
    expect(
      computeProximity({ ...self, status: "busy" }, [peer("a", 20)], new Set(["a"])).peers,
    ).toEqual([]);
  });

  it("connects everyone in the same private room at full volume and excludes outsiders", () => {
    const me = { id: "me", x: 0, y: 0, areaId: "room-a", status: "free" };
    const res = computeProximity(
      me,
      [
        peer("inside", 500, 0, "room-a"),
        peer("outside", 10, 0, "open"),
        peer("other-room", 10, 0, "room-b"),
      ],
      new Set(),
    );
    expect(res.peers).toHaveLength(1);
    expect(res.peers[0]?.sessionId).toBe("inside");
    expect(res.peers[0]?.volume).toBe(1);
  });
});

describe("RateLimiter", () => {
  it("allows up to max requests per window and resets after the window passes", () => {
    const rl = new RateLimiter(3, 1000);
    expect(rl.allow("s1", 0)).toBe(true);
    expect(rl.allow("s1", 100)).toBe(true);
    expect(rl.allow("s1", 200)).toBe(true);
    expect(rl.allow("s1", 300)).toBe(false);
    // Different key is independent.
    expect(rl.allow("s2", 300)).toBe(true);
    // After 1000 ms from the first hit, one slot frees up.
    expect(rl.allow("s1", 1001)).toBe(true);
    rl.delete("s1");
    expect(rl.allow("s1", 1001)).toBe(true);
  });
});
