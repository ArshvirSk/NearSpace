"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Client, type Room } from "@colyseus/sdk";
import { AVATAR_COUNT, MAX_NAME_LENGTH, OfficeState, type JoinOptions } from "@nearspace/shared";
import { DeviceCheck } from "@/components/DeviceCheck";
import { ScreenShareView } from "@/components/ScreenShareView";
import { VideoTiles } from "@/components/VideoTiles";
import { createBus, type GameBus, type HudInfo } from "@/game/events";
import { parsePublicEnv } from "@/lib/env";
import { MediaController, type MediaSnapshot } from "@/media/MediaController";
import type { InitialMediaPrefs } from "@/media/deviceCheck";

/** Phase 1-2 test page. Phase 4 replaces it with /o/[inviteCode]. */
const MAIN_OFFICE_ID = "main";

const EMPTY_MEDIA: MediaSnapshot = {
  connection: "idle",
  errorMessage: null,
  deviceNotice: null,
  shareError: null,
  areaId: "open",
  micEnabled: false,
  camEnabled: false,
  isSharing: false,
  activeShare: null,
  audioPlaybackBlocked: false,
  localVideoTrack: null,
  remoteTiles: [],
  hearYou: [],
};

type Phase =
  | { kind: "form" }
  | { kind: "connecting" }
  | {
      kind: "in";
      room: Room<OfficeState>;
      bus: GameBus;
      prefs: InitialMediaPrefs;
      name: string;
      avatarId: number;
    }
  | { kind: "error"; message: string }
  | { kind: "left" };

function AvatarPreview({ id, size = 56 }: { id: number; size?: number }) {
  const scale = size / 32;
  return (
    <span
      aria-hidden
      style={{
        display: "inline-block",
        width: size,
        height: size,
        backgroundImage: "url(/assets/avatars.png)",
        backgroundSize: `${AVATAR_COUNT * 3 * 32 * scale}px ${4 * 32 * scale}px`,
        backgroundPosition: `${-id * 3 * 32 * scale}px 0`,
        imageRendering: "pixelated",
      }}
    />
  );
}

export function PlayClient() {
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [name, setName] = useState("");
  const [avatarId, setAvatarId] = useState(0);
  const [mediaPrefs, setMediaPrefs] = useState<InitialMediaPrefs>({
    micEnabled: true,
    camEnabled: true,
  });

  const onLeft = useCallback(() => setPhase({ kind: "left" }), []);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setPhase({ kind: "connecting" });
    const env = parsePublicEnv({ NEXT_PUBLIC_REALTIME_URL: process.env.NEXT_PUBLIC_REALTIME_URL });
    const trimmed = name.trim();
    const options: JoinOptions = { name: trimmed, avatarId };
    try {
      const room = await new Client(env.NEXT_PUBLIC_REALTIME_URL).joinById<OfficeState>(
        MAIN_OFFICE_ID,
        options,
        OfficeState,
      );
      setPhase({
        kind: "in",
        room,
        bus: createBus(),
        prefs: mediaPrefs,
        name: trimmed,
        avatarId,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not connect";
      setPhase({ kind: "error", message });
    }
  }

  // The room is owned here, not in <Office>, so React StrictMode's dev double-mount cannot drop it.
  const room = phase.kind === "in" ? phase.room : null;
  useEffect(() => {
    if (!room) return;
    return () => {
      void room.leave();
    };
  }, [room]);

  if (phase.kind === "in") {
    return (
      <Office
        room={phase.room}
        bus={phase.bus}
        prefs={phase.prefs}
        selfName={phase.name}
        selfAvatarId={phase.avatarId}
        onLeft={onLeft}
      />
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Join the office</h1>
        <p className="mt-1 text-sm text-muted">
          Pick your name and avatar, check your mic and camera, then walk in.
        </p>
      </div>
      {phase.kind === "error" && (
        <p role="alert" className="rounded border border-red-500/50 p-3 text-sm">
          Could not join: {phase.message}
        </p>
      )}
      {phase.kind === "left" && (
        <p role="status" className="rounded border border-current/30 p-3 text-sm">
          You left the office.
        </p>
      )}
      <form onSubmit={join} className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm">
            Your name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={MAX_NAME_LENGTH}
              required
              className="rounded border border-current/30 bg-transparent px-3 py-2 text-base"
            />
          </label>
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1 text-sm">Avatar</legend>
            {Array.from({ length: AVATAR_COUNT }, (_, i) => (
              <label
                key={i}
                className={`cursor-pointer rounded border p-1 ${
                  avatarId === i ? "border-accent ring-2 ring-accent" : "border-current/20"
                }`}
              >
                <input
                  type="radio"
                  name="avatar"
                  className="sr-only"
                  checked={avatarId === i}
                  onChange={() => setAvatarId(i)}
                  aria-label={`Avatar ${i + 1}`}
                />
                <AvatarPreview id={i} />
              </label>
            ))}
          </fieldset>
          <button
            type="submit"
            disabled={phase.kind === "connecting" || name.trim() === ""}
            className="mt-2 rounded bg-accent px-4 py-2.5 font-medium text-white disabled:opacity-50"
          >
            {phase.kind === "connecting" ? "Connecting…" : "Enter"}
          </button>
        </div>
        <DeviceCheck value={mediaPrefs} onChange={setMediaPrefs} />
      </form>
    </main>
  );
}

function Office({
  room,
  bus,
  prefs,
  selfName,
  selfAvatarId,
  onLeft,
}: {
  room: Room<OfficeState>;
  bus: GameBus;
  prefs: InitialMediaPrefs;
  selfName: string;
  selfAvatarId: number;
  onLeft: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<MediaController | null>(null);
  const [hud, setHud] = useState<HudInfo | null>(null);
  const [media, setMedia] = useState<MediaSnapshot>(EMPTY_MEDIA);

  useEffect(() => {
    let game: { destroy: (removeCanvas: boolean) => void } | undefined;
    let cancelled = false;
    const offHud = bus.on("hud", setHud);
    const offDisc = bus.on("disconnected", onLeft);
    // Phaser touches `window` when imported, so load it only in the browser.
    void import("@/game/createGame").then(({ createGame }) => {
      if (cancelled || !host.current) return;
      game = createGame(host.current, { room, bus });
    });
    return () => {
      cancelled = true;
      offHud();
      offDisc();
      game?.destroy(true);
    };
  }, [room, bus, onLeft]);

  useEffect(() => {
    const controller = new MediaController(room, prefs, setMedia);
    mediaRef.current = controller;
    return () => {
      controller.destroy();
      mediaRef.current = null;
    };
  }, [room, prefs]);

  const hearText = (() => {
    const inPrivate = (hud?.areaId ?? "open") !== "open";
    if (media.hearYou.length === 0) {
      return inPrivate ? "Alone in this room" : "No one nearby";
    }
    const names = media.hearYou.map((h) => h.name).join(", ");
    return inPrivate ? `Room hears you: ${names}` : `Can hear you: ${names}`;
  })();

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" data-testid="game" />

      {/* Top overlay: zone + audience badge + nearby video tiles */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center gap-2 p-3">
        <div className="flex w-full items-start justify-between gap-3">
          <div className="pointer-events-auto flex flex-col gap-1">
            <div
              data-testid="hud"
              data-x={hud?.x ?? ""}
              data-y={hud?.y ?? ""}
              data-area={hud?.areaId ?? ""}
              data-people={hud?.people ?? ""}
              data-others={JSON.stringify(hud?.others ?? [])}
              className="rounded-lg bg-black/70 px-3 py-1.5 text-xs text-white backdrop-blur"
            >
              {hud ? `${hud.zone} · ${hud.people} here` : "Loading…"}
            </div>
            <div
              data-testid="audience"
              className={`rounded-lg px-3 py-1 text-xs backdrop-blur ${
                media.hearYou.length > 0 && media.micEnabled
                  ? "bg-emerald-700/90 text-white"
                  : "bg-black/65 text-white/90"
              }`}
            >
              {hearText}
            </div>
          </div>

          <div className="min-w-0 flex-1 flex justify-center">
            <VideoTiles
              selfName={selfName}
              selfAvatarId={selfAvatarId}
              micEnabled={media.micEnabled}
              localVideoTrack={media.localVideoTrack}
              remoteTiles={media.remoteTiles}
            />
          </div>

          <div className="pointer-events-auto shrink-0 rounded-lg bg-black/70 px-2.5 py-1.5 text-[11px] text-white/90 backdrop-blur">
            Media:{" "}
            <span
              data-testid="media-status"
              className={
                media.connection === "connected"
                  ? "text-emerald-400"
                  : media.connection === "connecting"
                    ? "text-amber-300"
                    : "text-red-300"
              }
            >
              {media.connection}
            </span>
          </div>
        </div>

        {media.errorMessage && (
          <div
            role="alert"
            data-testid="media-error"
            className="pointer-events-auto flex items-center gap-3 rounded-lg border border-amber-400/50 bg-zinc-900/90 px-3 py-2 text-xs text-amber-100 shadow"
          >
            <span>{media.errorMessage}</span>
            <button
              type="button"
              onClick={() => mediaRef.current?.retry()}
              className="rounded border border-white/30 px-2 py-0.5 hover:bg-white/10"
            >
              Retry
            </button>
          </div>
        )}

        {media.deviceNotice && (
          <div
            role="alert"
            className="pointer-events-auto flex max-w-lg items-center gap-2 rounded-lg border border-amber-400/50 bg-zinc-900/90 px-3 py-2 text-xs text-amber-100 shadow"
          >
            <span>{media.deviceNotice}</span>
            <button
              type="button"
              aria-label="Dismiss device notice"
              onClick={() => mediaRef.current?.dismissDeviceNotice()}
              className="rounded border border-white/25 px-1.5 py-0.5 text-[10px] hover:bg-white/10"
            >
              ×
            </button>
          </div>
        )}

        {media.shareError && (
          <div
            role="alert"
            data-testid="share-error"
            className="pointer-events-auto flex max-w-lg items-center gap-2 rounded-lg border border-amber-400/50 bg-zinc-900/90 px-3 py-2 text-xs text-amber-100 shadow"
          >
            <span>{media.shareError}</span>
            <button
              type="button"
              aria-label="Dismiss screen share notice"
              onClick={() => mediaRef.current?.dismissShareError()}
              className="rounded border border-white/25 px-1.5 py-0.5 text-[10px] hover:bg-white/10"
            >
              ×
            </button>
          </div>
        )}

        {media.audioPlaybackBlocked && media.connection === "connected" && (
          <button
            type="button"
            onClick={() => void mediaRef.current?.startAudio()}
            className="pointer-events-auto rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white shadow"
          >
            Enable audio playback
          </button>
        )}
      </div>

      {media.activeShare && (
        <ScreenShareView
          share={media.activeShare}
          onStop={() => void mediaRef.current?.stopShare()}
        />
      )}

      {/* Bottom controls */}
      <div className="pointer-events-auto absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-white/15 bg-zinc-900/85 px-3 py-2 text-xs text-white shadow-lg backdrop-blur">
        <button
          type="button"
          onClick={() => void mediaRef.current?.setMicEnabled(!media.micEnabled)}
          disabled={media.connection !== "connected"}
          aria-pressed={media.micEnabled}
          className={`rounded-lg px-3 py-2 font-medium disabled:opacity-40 ${
            media.micEnabled
              ? "bg-emerald-600 text-white hover:bg-emerald-500"
              : "bg-white/15 text-white hover:bg-white/25"
          }`}
        >
          {media.micEnabled ? "Mic LIVE" : "Mic OFF"}
        </button>
        <button
          type="button"
          onClick={() => void mediaRef.current?.setCamEnabled(!media.camEnabled)}
          disabled={media.connection !== "connected"}
          aria-pressed={media.camEnabled}
          className={`rounded-lg px-3 py-2 font-medium disabled:opacity-40 ${
            media.camEnabled
              ? "bg-emerald-600 text-white hover:bg-emerald-500"
              : "bg-white/15 text-white hover:bg-white/25"
          }`}
        >
          {media.camEnabled ? "Cam LIVE" : "Cam OFF"}
        </button>
        <button
          type="button"
          data-testid="share-button"
          onClick={() => {
            if (media.isSharing) void mediaRef.current?.stopShare();
            else mediaRef.current?.requestShare();
          }}
          disabled={
            media.connection !== "connected" ||
            (media.activeShare !== null && !media.activeShare.isSelf)
          }
          aria-pressed={media.isSharing}
          className={`rounded-lg px-3 py-2 font-medium disabled:opacity-40 ${
            media.isSharing
              ? "bg-accent text-white hover:opacity-90"
              : "bg-white/15 text-white hover:bg-white/25"
          }`}
        >
          {media.isSharing
            ? "Stop sharing"
            : media.activeShare
              ? `${media.activeShare.name} sharing`
              : "Share screen"}
        </button>
        <button
          type="button"
          onClick={() => void room.leave()}
          className="rounded-lg bg-red-600/85 px-3 py-2 font-medium text-white hover:bg-red-500"
        >
          Leave
        </button>
      </div>
    </div>
  );
}
