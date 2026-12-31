"use client";

import { useEffect, useRef } from "react";
import { AVATAR_COUNT } from "@nearspace/shared";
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
        backgroundImage: "url(/assets/avatars.png)",
        backgroundSize: `${AVATAR_COUNT * 3 * 32 * scale}px ${4 * 32 * scale}px`,
        backgroundPosition: `${-id * 3 * 32 * scale}px 0`,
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

interface VideoTilesProps {
  selfName: string;
  selfAvatarId: number;
  micEnabled: boolean;
  localVideoTrack: LocalVideoTrack | null;
  remoteTiles: RemoteTile[];
}

export function VideoTiles({
  selfName,
  selfAvatarId,
  micEnabled,
  localVideoTrack,
  remoteTiles,
}: VideoTilesProps) {
  const videoPeers = remoteTiles.filter((t) => t.videoWanted);
  const audioOnlyCount = remoteTiles.length - videoPeers.length;

  return (
    <div
      data-testid="video-tiles"
      className="pointer-events-auto flex max-w-full items-center gap-2 overflow-x-auto pb-1"
    >
      {/* Self tile */}
      <div className="relative flex h-20 w-28 shrink-0 flex-col items-center justify-center overflow-hidden rounded-lg border border-white/20 bg-zinc-900/85 text-white shadow">
        {localVideoTrack ? (
          <TrackVideo track={localVideoTrack} mirrored />
        ) : (
          <AvatarBadge id={selfAvatarId} size={40} />
        )}
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/60 px-1.5 py-0.5 text-[10px]">
          <span className="truncate">{selfName} (you)</span>
          <span className={micEnabled ? "text-emerald-400" : "text-white/50"}>
            {micEnabled ? "LIVE" : "OFF"}
          </span>
        </div>
      </div>

      {/* Nearby peers (up to 6 videos) */}
      {videoPeers.map((tile) => (
        <div
          key={tile.sessionId}
          data-testid={`tile-${tile.name}`}
          className="relative flex h-20 w-28 shrink-0 flex-col items-center justify-center overflow-hidden rounded-lg border border-white/20 bg-zinc-900/85 text-white shadow"
        >
          {tile.videoTrack && !tile.camMuted ? (
            <TrackVideo track={tile.videoTrack} />
          ) : (
            <AvatarBadge id={tile.avatarId} size={40} />
          )}
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/60 px-1.5 py-0.5 text-[10px]">
            <span className="truncate">{tile.name}</span>
            <span className={tile.micMuted ? "text-white/50" : "text-emerald-400"}>
              {tile.micMuted ? "Muted" : `${Math.round(tile.volume * 100)}%`}
            </span>
          </div>
        </div>
      ))}

      {audioOnlyCount > 0 && (
        <div className="flex h-20 shrink-0 items-center rounded-lg border border-white/20 bg-zinc-900/80 px-3 text-[11px] text-white/85">
          +{audioOnlyCount} audio only
        </div>
      )}
    </div>
  );
}
