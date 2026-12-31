"use client";

import { useEffect, useRef, useState } from "react";
import type { LocalVideoTrack, RemoteVideoTrack } from "livekit-client";
import type { ActiveScreenShare } from "@/media/MediaController";

function ScreenVideo({ track }: { track: LocalVideoTrack | RemoteVideoTrack }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  return <video ref={ref} autoPlay playsInline muted className="h-full w-full object-contain" />;
}

interface ScreenShareViewProps {
  share: ActiveScreenShare;
  onStop: () => void;
}

export function ScreenShareView({ share, onStop }: ScreenShareViewProps) {
  const [enlarged, setEnlarged] = useState(false);

  useEffect(() => {
    if (!enlarged) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEnlarged(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enlarged]);

  const title = share.isSelf ? "You are sharing your screen" : `${share.name} is sharing`;

  if (enlarged) {
    return (
      <div
        role="dialog"
        aria-label={title}
        data-testid="screen-share-modal"
        className="pointer-events-auto fixed inset-0 z-50 flex flex-col bg-black/90 p-4 backdrop-blur"
      >
        <div className="mb-3 flex items-center justify-between text-sm text-white">
          <span className="font-medium">{title}</span>
          <div className="flex items-center gap-2">
            {share.isSelf && (
              <button
                type="button"
                onClick={onStop}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500"
              >
                Stop sharing
              </button>
            )}
            <button
              type="button"
              onClick={() => setEnlarged(false)}
              className="rounded-lg border border-white/25 px-3 py-1.5 text-xs text-white hover:bg-white/10"
            >
              Shrink (Esc)
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-white/15 bg-black">
          {share.videoTrack ? (
            <ScreenVideo track={share.videoTrack} />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-white/70">
              Waiting for screen stream…
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="screen-share-card"
      className="pointer-events-auto absolute right-3 top-28 z-20 flex w-72 flex-col overflow-hidden rounded-xl border border-white/20 bg-zinc-900/90 text-white shadow-xl backdrop-blur"
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-2.5 py-1.5 text-[11px]">
        <span className="truncate font-medium">{title}</span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setEnlarged(true)}
            className="rounded border border-white/25 px-2 py-0.5 hover:bg-white/10"
          >
            Enlarge
          </button>
          {share.isSelf && (
            <button
              type="button"
              onClick={onStop}
              className="rounded bg-red-600/90 px-2 py-0.5 hover:bg-red-500"
            >
              Stop
            </button>
          )}
        </div>
      </div>
      <div className="aspect-video w-full bg-black">
        {share.videoTrack ? (
          <ScreenVideo track={share.videoTrack} />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-white/70">
            Waiting for screen stream…
          </div>
        )}
      </div>
    </div>
  );
}
