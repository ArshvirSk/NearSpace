"use client";

import { useEffect, useRef, useState } from "react";
import { ASSETS, AVATAR_COUNT, AVATAR_FRAMES } from "@nearspace/shared";
import type { LocalVideoTrack, RemoteVideoTrack } from "livekit-client";
import type { RemoteTile } from "@/media/MediaController";

function AvatarBadge({ id, size = 40 }: { id: number; size?: number }) {
  const scale = size / 32;
  return (
    <span
      aria-hidden
      style={{
        display: "inline-block",
        width: size,
        height: size,
        backgroundImage: `url(${ASSETS.avatars})`,
        backgroundSize: `${AVATAR_FRAMES * 32 * scale}px ${AVATAR_COUNT * 4 * 32 * scale}px`,
        backgroundPosition: `0 ${-id * 4 * 32 * scale}px`,
        imageRendering: "pixelated",
      }}
    />
  );
}

function TrackVideo({
  track,
  mirrored = false,
}: {
  track: LocalVideoTrack | RemoteVideoTrack;
  mirrored?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={mirrored}
      className={`h-full w-full object-cover ${mirrored ? "-scale-x-100" : ""}`}
    />
  );
}

export interface DemoBotTileInfo {
  name: string;
  avatarId: number;
  volume: number;
  muted: boolean;
  onToggleMute: () => void;
}

interface RemoteVideoTilesProps {
  remoteTiles: RemoteTile[];
  demoBotTile?: DemoBotTileInfo | null;
}

/**
 * Floating peer video tiles. Renders ONLY when at least one other person
 * (or the Demo Bot) is connected, so the map stays completely unobstructed when alone.
 */
export function VideoTiles({ remoteTiles, demoBotTile }: RemoteVideoTilesProps) {
  const videoPeers = remoteTiles.filter((t) => t.videoWanted);
  const audioOnlyCount = remoteTiles.length - videoPeers.length;

  if (videoPeers.length === 0 && audioOnlyCount === 0 && !demoBotTile) {
    return null;
  }

  return (
    <div
      data-testid="video-tiles"
      className="pointer-events-auto flex max-w-[min(92vw,960px)] items-center gap-2.5 overflow-x-auto rounded-2xl border border-white/15 bg-zinc-950/75 p-2 shadow-2xl backdrop-blur-md"
    >
      {/* Local Web Audio Demo Bot tile */}
      {demoBotTile && (
        <button
          type="button"
          data-testid="tile-demo-bot"
          onClick={demoBotTile.onToggleMute}
          title={demoBotTile.muted ? "Unmute Demo Bot" : "Mute Demo Bot"}
          className="relative flex h-24 w-40 shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-emerald-400/60 bg-teal-950/90 text-white shadow-lg transition hover:border-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <span className="absolute left-1.5 top-1.5 rounded bg-emerald-500/90 px-1.5 py-0.5 text-[9px] font-bold uppercase text-black">
            Bot
          </span>
          <AvatarBadge id={demoBotTile.avatarId} size={42} />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/70 px-2 py-0.5 text-[11px]">
            <span className="truncate font-medium">{demoBotTile.name}</span>
            <span className={demoBotTile.muted ? "text-white/50" : "text-emerald-400"}>
              {demoBotTile.muted ? "Muted" : `${Math.round(demoBotTile.volume * 100)}%`}
            </span>
          </div>
        </button>
      )}

      {/* Nearby peers (up to 6 videos) */}
      {videoPeers.map((tile) => (
        <div
          key={tile.sessionId}
          data-testid={`tile-${tile.name}`}
          className="relative flex h-24 w-40 shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-white/20 bg-zinc-900/90 text-white shadow-lg"
        >
          {tile.videoTrack && !tile.camMuted ? (
            <TrackVideo track={tile.videoTrack} />
          ) : (
            <AvatarBadge id={tile.avatarId} size={42} />
          )}
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/70 px-2 py-0.5 text-[11px]">
            <span className="truncate font-medium">{tile.name}</span>
            <span className={tile.micMuted ? "text-white/50" : "text-emerald-400"}>
              {tile.micMuted ? "Muted" : `${Math.round(tile.volume * 100)}%`}
            </span>
          </div>
        </div>
      ))}

      {audioOnlyCount > 0 && (
        <div className="flex h-24 shrink-0 items-center rounded-xl border border-white/20 bg-zinc-900/85 px-3 text-xs text-white/85 shadow">
          +{audioOnlyCount} audio only
        </div>
      )}
    </div>
  );
}

interface SelfViewTileProps {
  selfName: string;
  selfAvatarId: number;
  micEnabled: boolean;
  camEnabled?: boolean;
  localVideoTrack: LocalVideoTrack | null;
  rightOffsetPx: number;
}

/**
 * Small movable self-view tile anchored bottom-right (shifts left cleanly
 * past Chat or Manage Office panels so neither panel ever covers it).
 */
export function SelfViewTile({
  selfName,
  selfAvatarId,
  micEnabled,
  camEnabled,
  localVideoTrack,
  rightOffsetPx,
}: SelfViewTileProps) {
  const isCamLive = Boolean((camEnabled ?? true) && localVideoTrack);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [minimized, setMinimized] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
  } | null>(null);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      baseX: offset.x,
      baseY: offset.y,
    };
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    setOffset({
      x: dragRef.current.baseX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.baseY + (e.clientY - dragRef.current.startY),
    });
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already released.
    }
  }

  return (
    <div
      data-testid="self-view-tile"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      title="Drag to move self-view"
      style={{
        right: `${rightOffsetPx}px`,
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
      }}
      className="pointer-events-auto fixed bottom-20 z-20 cursor-grab select-none transition-[right] duration-200 active:cursor-grabbing"
    >
      {minimized ? (
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="flex items-center gap-2 rounded-full border border-white/20 bg-zinc-900/90 px-3 py-1.5 text-xs text-white shadow-xl backdrop-blur hover:bg-zinc-800"
        >
          <span
            className={`h-2 w-2 rounded-full ${micEnabled ? "bg-emerald-400" : "bg-white/40"}`}
          />
          <span className="max-w-24 truncate font-medium">{selfName}</span>
          <span className="text-[10px] text-white/60">↗</span>
        </button>
      ) : (
        <div className="relative flex h-24 w-36 flex-col items-center justify-center overflow-hidden rounded-xl border border-white/20 bg-zinc-900/90 text-white shadow-2xl backdrop-blur">
          <button
            type="button"
            aria-label="Minimize self-view"
            onClick={() => setMinimized(true)}
            className="absolute right-1.5 top-1.5 z-10 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white/75 hover:bg-black/80 hover:text-white"
          >
            –
          </button>
          {localVideoTrack ? (
            <TrackVideo track={localVideoTrack} mirrored />
          ) : (
            <AvatarBadge id={selfAvatarId} size={38} />
          )}
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/70 px-2 py-0.5 text-[10px]">
            <span className="truncate font-medium">{selfName}</span>
            <span
              data-testid="self-view-status"
              className={
                isCamLive
                  ? "font-semibold text-emerald-400"
                  : micEnabled
                    ? "text-sky-300"
                    : "text-white/50"
              }
            >
              {isCamLive ? "LIVE" : micEnabled ? "MIC ON" : "OFF"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
