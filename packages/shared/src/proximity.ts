import {
  CONNECT_RADIUS,
  DISCONNECT_RADIUS,
  FULL_VOLUME_RADIUS,
  LIVEKIT_ROOM_PREFIX,
  MAX_VIDEO_TILES,
} from "./constants";

export interface ProximitySubject {
  id: string;
  x: number;
  y: number;
  areaId: string;
  status: string;
}

export interface ProximityPeerInput extends ProximitySubject {
  userId: string;
}

export interface ProximityPeer {
  sessionId: string;
  userId: string;
  distance: number;
  volume: number;
  audio: boolean;
  video: boolean;
}

export interface ProximityResult {
  connectedIds: Set<string>;
  peers: ProximityPeer[];
}

/** Deterministic LiveKit room name for an office area. One room for open floor, one per private room. */
export function livekitRoomName(officeId: string, areaId: string): string {
  const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${LIVEKIT_ROOM_PREFIX}_${safe(officeId)}_${safe(areaId)}`;
}

/** Audio gain in [0, 1] for a distance in pixels on the open floor. */
export function volumeForDistance(distancePx: number): number {
  if (distancePx <= FULL_VOLUME_RADIUS) return 1;
  if (distancePx >= DISCONNECT_RADIUS) return 0;
  const span = DISCONNECT_RADIUS - FULL_VOLUME_RADIUS;
  return Math.max(0, Math.min(1, 1 - (distancePx - FULL_VOLUME_RADIUS) / span));
}

/**
 * Decides which peers should be subscribed to for audio and video, applying hysteresis on the
 * open floor (connect <= 160 px, disconnect > 200 px) and capping video subscriptions at 6.
 */
export function computeProximity(
  self: ProximitySubject,
  peers: ProximityPeerInput[],
  currentlyConnected: ReadonlySet<string>,
): ProximityResult {
  const inPrivateRoom = self.areaId !== "open";
  const candidates: Array<{ peer: ProximityPeerInput; distance: number; volume: number }> = [];

  for (const peer of peers) {
    if (peer.id === self.id) continue;
    if (peer.areaId !== self.areaId) continue;

    const distance = Math.hypot(peer.x - self.x, peer.y - self.y);

    if (inPrivateRoom) {
      candidates.push({ peer, distance, volume: 1 });
      continue;
    }

    // Open floor: busy blocks proximity connections in either direction.
    if (self.status === "busy" || peer.status === "busy") continue;

    const threshold = currentlyConnected.has(peer.id) ? DISCONNECT_RADIUS : CONNECT_RADIUS;
    if (distance <= threshold) {
      candidates.push({ peer, distance, volume: volumeForDistance(distance) });
    }
  }

  candidates.sort((a, b) => a.distance - b.distance);

  const connectedIds = new Set<string>();
  const resultPeers: ProximityPeer[] = candidates.map((c, index) => {
    connectedIds.add(c.peer.id);
    return {
      sessionId: c.peer.id,
      userId: c.peer.userId,
      distance: c.distance,
      volume: c.volume,
      audio: true,
      video: index < MAX_VIDEO_TILES,
    };
  });

  return { connectedIds, peers: resultPeers };
}
