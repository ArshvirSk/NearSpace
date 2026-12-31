import type { Room as ColyseusRoom } from "@colyseus/sdk";
import {
  MSG,
  computeProximity,
  type MediaTokenPayload,
  type OfficeState,
  type ServerErrorPayload,
} from "@nearspace/shared";
import {
  Room as LiveKitRoom,
  RoomEvent,
  Track,
  type RemoteAudioTrack,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type RemoteVideoTrack,
  type LocalVideoTrack,
} from "livekit-client";
import { classifyMediaError, describeMediaError, type InitialMediaPrefs } from "./deviceCheck";

export type MediaConnectionState = "idle" | "connecting" | "connected" | "unavailable" | "error";

export interface RemoteTile {
  sessionId: string;
  userId: string;
  name: string;
  avatarId: number;
  distance: number;
  volume: number;
  videoTrack: RemoteVideoTrack | null;
  videoWanted: boolean;
  audioSubscribed: boolean;
  micMuted: boolean;
  camMuted: boolean;
}

export interface MediaSnapshot {
  connection: MediaConnectionState;
  errorMessage: string | null;
  deviceNotice: string | null;
  areaId: string;
  micEnabled: boolean;
  camEnabled: boolean;
  audioPlaybackBlocked: boolean;
  localVideoTrack: LocalVideoTrack | null;
  remoteTiles: RemoteTile[];
  hearYou: Array<{ sessionId: string; name: string }>;
}

const PROXIMITY_TICK_MS = 150;
const TOKEN_REQUEST_COOLDOWN_MS = 2500;

/**
 * Manages the LiveKit room and open-floor proximity subscriptions outside React.
 * React only subscribes to throttled MediaSnapshot updates.
 */
export class MediaController {
  private lkRoom: LiveKitRoom | null = null;
  private audioContainer: HTMLDivElement;
  private attachedAudio = new Map<string, { track: RemoteAudioTrack; el: HTMLMediaElement }>();
  private connectedIds = new Set<string>();
  private currentAreaId = "open";
  private connectingAreaId: string | null = null;
  private connection: MediaConnectionState = "idle";
  private errorMessage: string | null = null;
  private deviceNotice: string | null = null;
  private micWanted: boolean;
  private camWanted: boolean;
  private micEnabled = false;
  private camEnabled = false;
  private audioDeviceId?: string;
  private videoDeviceId?: string;
  private audioPlaybackBlocked = false;
  private localVideoTrack: LocalVideoTrack | null = null;
  private remoteTiles: RemoteTile[] = [];
  private hearYou: Array<{ sessionId: string; name: string }> = [];
  private lastTokenRequestAt = 0;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private destroyed = false;
  private generation = 0;
  private lastEmitKey = "";
  private offHandlers: Array<() => void> = [];

  constructor(
    private readonly colyseusRoom: ColyseusRoom<OfficeState>,
    prefs: InitialMediaPrefs,
    private readonly onSnapshot: (snap: MediaSnapshot) => void,
  ) {
    this.micWanted = prefs.micEnabled;
    this.camWanted = prefs.camEnabled;
    this.audioDeviceId = prefs.audioDeviceId;
    this.videoDeviceId = prefs.videoDeviceId;

    this.audioContainer = document.createElement("div");
    this.audioContainer.setAttribute("data-nearspace-audio", "true");
    this.audioContainer.style.display = "none";
    document.body.appendChild(this.audioContainer);

    this.currentAreaId = this.selfAreaId();

    this.offHandlers.push(
      this.colyseusRoom.onMessage(MSG.mediaToken, (payload: MediaTokenPayload) => {
        void this.handleToken(payload);
      }),
      this.colyseusRoom.onMessage(MSG.error, (payload: ServerErrorPayload) => {
        if (payload.scope !== "media") return;
        if (this.destroyed) return;
        this.connectingAreaId = null;
        this.connection =
          payload.code === "media_unavailable" || payload.code === "quota_exceeded"
            ? "unavailable"
            : "error";
        this.errorMessage = payload.message;
        this.emit();
      }),
    );

    this.emit();
    // Defer the initial token request one tick so React StrictMode's immediate dev unmount
    // cancels cleanly without opening and aborting a real LiveKit connection.
    this.startTimer = setTimeout(() => {
      this.startTimer = null;
      this.requestTokenForArea(this.currentAreaId, true);
    }, 0);
    this.timer = setInterval(() => this.tick(), PROXIMITY_TICK_MS);
  }

  private selfAreaId(): string {
    return this.colyseusRoom.state.players.get(this.colyseusRoom.sessionId)?.areaId ?? "open";
  }

  private emit(): void {
    if (this.destroyed) return;
    const key = [
      this.connection,
      this.errorMessage ?? "",
      this.deviceNotice ?? "",
      this.currentAreaId,
      this.micEnabled ? "1" : "0",
      this.camEnabled ? "1" : "0",
      this.audioPlaybackBlocked ? "1" : "0",
      this.localVideoTrack?.sid ?? "",
      ...this.remoteTiles.map(
        (t) =>
          `${t.sessionId}:${Math.round(t.volume * 20)}:${t.videoTrack?.sid ?? ""}:${t.videoWanted ? 1 : 0}:${t.audioSubscribed ? 1 : 0}:${t.micMuted ? 1 : 0}:${t.camMuted ? 1 : 0}`,
      ),
    ].join("|");
    if (key === this.lastEmitKey) return;
    this.lastEmitKey = key;
    this.onSnapshot({
      connection: this.connection,
      errorMessage: this.errorMessage,
      deviceNotice: this.deviceNotice,
      areaId: this.currentAreaId,
      micEnabled: this.micEnabled,
      camEnabled: this.camEnabled,
      audioPlaybackBlocked: this.audioPlaybackBlocked,
      localVideoTrack: this.localVideoTrack,
      remoteTiles: this.remoteTiles,
      hearYou: this.hearYou,
    });
  }

  private requestTokenForArea(areaId: string, force = false): void {
    if (this.destroyed) return;
    const now = Date.now();
    if (!force && now - this.lastTokenRequestAt < TOKEN_REQUEST_COOLDOWN_MS) return;
    this.lastTokenRequestAt = now;
    this.currentAreaId = areaId;
    this.connectingAreaId = areaId;
    this.connection = "connecting";
    this.errorMessage = null;
    this.emit();
    this.colyseusRoom.send(MSG.mediaToken, {});
  }

  private async disconnectLiveKit(): Promise<void> {
    this.generation += 1;
    this.clearAttachedAudio();
    const room = this.lkRoom;
    this.lkRoom = null;
    this.localVideoTrack = null;
    this.micEnabled = false;
    this.camEnabled = false;
    if (room) {
      room.removeAllListeners();
      try {
        await room.disconnect();
      } catch {
        // Ignore disconnect errors when switching rooms or tearing down.
      }
    }
  }

  private async handleToken(payload: MediaTokenPayload): Promise<void> {
    if (this.destroyed) return;
    // Ignore stale token if the player has already moved to a different area.
    if (payload.areaId !== this.selfAreaId()) return;

    await this.disconnectLiveKit();
    if (this.destroyed || payload.areaId !== this.selfAreaId()) return;

    const myGen = this.generation;
    const room = new LiveKitRoom({
      // Open-floor proximity relies on explicit per-track subscriptions.
      adaptiveStream: true,
      dynacast: true,
    });
    this.lkRoom = room;
    this.connectingAreaId = payload.areaId;

    room.on(
      RoomEvent.TrackSubscribed,
      (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
        if (this.generation !== myGen) return;
        if (track.kind === Track.Kind.Audio && pub.source === Track.Source.Microphone) {
          this.attachAudio(p.identity, track as RemoteAudioTrack);
        }
        this.syncSubscriptions();
      },
    );
    room.on(
      RoomEvent.TrackUnsubscribed,
      (_track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
        if (this.generation !== myGen) return;
        if (pub.source === Track.Source.Microphone) {
          this.detachAudio(p.identity);
        }
        this.syncSubscriptions();
      },
    );
    room.on(RoomEvent.TrackPublished, () => {
      if (this.generation === myGen) this.syncSubscriptions();
    });
    room.on(RoomEvent.TrackUnpublished, (_pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (this.generation !== myGen) return;
      this.detachAudio(p.identity);
      this.syncSubscriptions();
    });
    room.on(RoomEvent.ParticipantConnected, () => {
      if (this.generation === myGen) this.syncSubscriptions();
    });
    room.on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => {
      if (this.generation !== myGen) return;
      this.detachAudio(p.identity);
      this.syncSubscriptions();
    });
    room.on(RoomEvent.TrackMuted, () => {
      if (this.generation === myGen) this.syncSubscriptions();
    });
    room.on(RoomEvent.TrackUnmuted, () => {
      if (this.generation === myGen) this.syncSubscriptions();
    });
    room.on(RoomEvent.LocalTrackPublished, () => {
      if (this.generation === myGen) this.syncLocalState();
    });
    room.on(RoomEvent.LocalTrackUnpublished, () => {
      if (this.generation === myGen) this.syncLocalState();
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      if (this.generation !== myGen) return;
      this.audioPlaybackBlocked = !room.canPlaybackAudio;
      this.emit();
    });
    room.on(RoomEvent.Disconnected, () => {
      if (this.generation !== myGen || this.destroyed) return;
      this.clearAttachedAudio();
      this.localVideoTrack = null;
      this.micEnabled = false;
      this.camEnabled = false;
      // If we are still in the same area and did not trigger disconnect ourselves, mark unavailable.
      if (this.connectingAreaId === null && this.connection === "connected") {
        this.connection = "unavailable";
        this.errorMessage = "Audio and video disconnected. Movement still works.";
      }
      this.emit();
    });

    try {
      await room.connect(payload.url, payload.token, { autoSubscribe: false });
      if (this.generation !== myGen || this.destroyed) {
        await room.disconnect();
        return;
      }
      this.connectingAreaId = null;
      this.currentAreaId = payload.areaId;
      this.connection = "connected";
      this.errorMessage = null;
      this.audioPlaybackBlocked = !room.canPlaybackAudio;

      // Apply user's desired mic/cam state (survives area transitions).
      await this.applyMic(this.micWanted);
      await this.applyCam(this.camWanted);
      this.syncLocalState();
      this.syncSubscriptions();
    } catch {
      if (this.generation !== myGen || this.destroyed) return;
      this.connectingAreaId = null;
      this.connection = "unavailable";
      this.errorMessage =
        "Could not connect to audio and video. Check your network — movement still works.";
      this.emit();
    }
  }

  private tick(): void {
    if (this.destroyed) return;
    const areaId = this.selfAreaId();
    if (areaId !== this.currentAreaId) {
      // Server moved us into a new area: leave the old LiveKit room and request a fresh token.
      this.connectedIds.clear();
      void this.disconnectLiveKit();
      this.requestTokenForArea(areaId, true);
      return;
    }
    this.syncSubscriptions();
  }

  private syncSubscriptions(): void {
    const self = this.colyseusRoom.state.players.get(this.colyseusRoom.sessionId);
    if (!self) return;

    const peers: Array<{
      id: string;
      userId: string;
      name: string;
      avatarId: number;
      x: number;
      y: number;
      areaId: string;
      status: string;
    }> = [];
    for (const [id, p] of this.colyseusRoom.state.players.entries()) {
      if (id === this.colyseusRoom.sessionId) continue;
      peers.push({
        id,
        userId: p.userId,
        name: p.name,
        avatarId: p.avatarId,
        x: p.x,
        y: p.y,
        areaId: p.areaId,
        status: p.status,
      });
    }

    const prox = computeProximity(
      {
        id: this.colyseusRoom.sessionId,
        x: self.x,
        y: self.y,
        areaId: self.areaId,
        status: self.status,
      },
      peers,
      this.connectedIds,
    );
    this.connectedIds = prox.connectedIds;

    const peerById = new Map(peers.map((p) => [p.id, p]));
    const proxByUserId = new Map(prox.peers.map((p) => [p.userId, p]));

    const lk = this.lkRoom;
    const participantByIdentity = new Map<string, RemoteParticipant>();
    if (lk && this.connection === "connected") {
      for (const p of lk.remoteParticipants.values()) {
        participantByIdentity.set(p.identity, p);
        const target = proxByUserId.get(p.identity);
        const micPub = p.getTrackPublication(Track.Source.Microphone);
        const camPub = p.getTrackPublication(Track.Source.Camera);

        if (micPub) {
          const wantAudio = target !== undefined;
          if (micPub.isSubscribed !== wantAudio) {
            micPub.setSubscribed(wantAudio);
          }
          if (!wantAudio) {
            this.detachAudio(p.identity);
          } else if (micPub.track && micPub.track.kind === Track.Kind.Audio) {
            const audioTrack = micPub.track as RemoteAudioTrack;
            this.attachAudio(p.identity, audioTrack);
            audioTrack.setVolume(target.volume);
          }
        }
        if (camPub) {
          const wantVideo = target !== undefined && target.video;
          if (camPub.isSubscribed !== wantVideo) {
            camPub.setSubscribed(wantVideo);
          }
        }
      }
    }

    this.remoteTiles = prox.peers.map((pr) => {
      const info = peerById.get(pr.sessionId);
      const lkP = participantByIdentity.get(pr.userId);
      const micPub = lkP?.getTrackPublication(Track.Source.Microphone);
      const camPub = lkP?.getTrackPublication(Track.Source.Camera);
      const videoTrack =
        pr.video && camPub?.isSubscribed && camPub.track?.kind === Track.Kind.Video
          ? (camPub.track as RemoteVideoTrack)
          : null;
      return {
        sessionId: pr.sessionId,
        userId: pr.userId,
        name: info?.name ?? "Guest",
        avatarId: info?.avatarId ?? 0,
        distance: Math.round(pr.distance),
        volume: pr.volume,
        videoTrack,
        videoWanted: pr.video,
        audioSubscribed: Boolean(micPub?.isSubscribed),
        micMuted: micPub ? micPub.isMuted : true,
        camMuted: camPub ? camPub.isMuted : true,
      };
    });

    this.hearYou = prox.peers.map((pr) => ({
      sessionId: pr.sessionId,
      name: peerById.get(pr.sessionId)?.name ?? "Guest",
    }));

    this.emit();
  }

  private attachAudio(identity: string, track: RemoteAudioTrack): void {
    const existing = this.attachedAudio.get(identity);
    if (existing && existing.track === track) return;
    if (existing) this.detachAudio(identity);
    const el = track.attach();
    el.setAttribute("data-peer", identity);
    this.audioContainer.appendChild(el);
    this.attachedAudio.set(identity, { track, el });
  }

  private detachAudio(identity: string): void {
    const existing = this.attachedAudio.get(identity);
    if (!existing) return;
    try {
      existing.track.detach(existing.el);
    } catch {
      // Ignore detach errors.
    }
    existing.el.remove();
    this.attachedAudio.delete(identity);
  }

  private clearAttachedAudio(): void {
    for (const identity of [...this.attachedAudio.keys()]) {
      this.detachAudio(identity);
    }
  }

  private syncLocalState(): void {
    const lp = this.lkRoom?.localParticipant;
    if (!lp) {
      this.micEnabled = false;
      this.camEnabled = false;
      this.localVideoTrack = null;
      this.emit();
      return;
    }
    this.micEnabled = lp.isMicrophoneEnabled;
    this.camEnabled = lp.isCameraEnabled;
    const camPub = lp.getTrackPublication(Track.Source.Camera);
    this.localVideoTrack =
      camPub && !camPub.isMuted && camPub.videoTrack
        ? (camPub.videoTrack as LocalVideoTrack)
        : null;
    this.emit();
  }

  private async applyMic(enabled: boolean): Promise<void> {
    const lp = this.lkRoom?.localParticipant;
    if (!lp || this.connection !== "connected") return;
    try {
      await lp.setMicrophoneEnabled(
        enabled,
        enabled && this.audioDeviceId ? { deviceId: this.audioDeviceId } : undefined,
      );
      this.deviceNotice = null;
    } catch (err) {
      this.micWanted = false;
      this.deviceNotice = describeMediaError(classifyMediaError(err), "microphone");
    }
    this.syncLocalState();
  }

  private async applyCam(enabled: boolean): Promise<void> {
    const lp = this.lkRoom?.localParticipant;
    if (!lp || this.connection !== "connected") return;
    try {
      await lp.setCameraEnabled(
        enabled,
        enabled && this.videoDeviceId ? { deviceId: this.videoDeviceId } : undefined,
      );
      this.deviceNotice = null;
    } catch (err) {
      this.camWanted = false;
      this.deviceNotice = describeMediaError(classifyMediaError(err), "camera");
    }
    this.syncLocalState();
  }

  async setMicEnabled(enabled: boolean): Promise<void> {
    this.micWanted = enabled;
    await this.applyMic(enabled);
  }

  async setCamEnabled(enabled: boolean): Promise<void> {
    this.camWanted = enabled;
    await this.applyCam(enabled);
  }

  async startAudio(): Promise<void> {
    const lk = this.lkRoom;
    if (!lk) return;
    try {
      await lk.startAudio();
      this.audioPlaybackBlocked = !lk.canPlaybackAudio;
      this.emit();
    } catch {
      // Browser may still require a direct click.
    }
  }

  dismissDeviceNotice(): void {
    this.deviceNotice = null;
    this.emit();
  }

  retry(): void {
    this.requestTokenForArea(this.selfAreaId(), true);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.startTimer) {
      clearTimeout(this.startTimer);
      this.startTimer = null;
    }
    for (const off of this.offHandlers) off();
    this.offHandlers = [];
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    void this.disconnectLiveKit();
    this.audioContainer.remove();
  }
}
