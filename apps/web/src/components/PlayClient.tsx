"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Client, type Room } from "@colyseus/sdk";
import { AVATAR_COUNT, MAX_NAME_LENGTH, OfficeState, type JoinOptions } from "@nearspace/shared";
import { createBus, type GameBus, type HudInfo } from "@/game/events";
import { parsePublicEnv } from "@/lib/env";

/** Phase 1 test page. Phase 4 replaces it with /o/[inviteCode]. */
const MAIN_OFFICE_ID = "main";

type Phase =
  | { kind: "form" }
  | { kind: "connecting" }
  | { kind: "in"; room: Room<OfficeState>; bus: GameBus }
  | { kind: "error"; message: string }
  | { kind: "left" };

function AvatarPreview({ id, size = 64 }: { id: number; size?: number }) {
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

  const onLeft = useCallback(() => setPhase({ kind: "left" }), []);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setPhase({ kind: "connecting" });
    const env = parsePublicEnv({ NEXT_PUBLIC_REALTIME_URL: process.env.NEXT_PUBLIC_REALTIME_URL });
    const options: JoinOptions = { name: name.trim(), avatarId };
    try {
      const room = await new Client(env.NEXT_PUBLIC_REALTIME_URL).joinById<OfficeState>(
        MAIN_OFFICE_ID,
        options,
        OfficeState,
      );
      setPhase({ kind: "in", room, bus: createBus() });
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
    return <Office room={phase.room} bus={phase.bus} onLeft={onLeft} />;
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">Join the office</h1>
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
      <form onSubmit={join} className="flex flex-col gap-4">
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
          className="rounded bg-accent px-4 py-2 font-medium text-black disabled:opacity-50"
        >
          {phase.kind === "connecting" ? "Connecting…" : "Enter"}
        </button>
      </form>
    </main>
  );
}

function Office({
  room,
  bus,
  onLeft,
}: {
  room: Room<OfficeState>;
  bus: GameBus;
  onLeft: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [hud, setHud] = useState<HudInfo | null>(null);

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

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" data-testid="game" />
      <div
        data-testid="hud"
        data-x={hud?.x ?? ""}
        data-y={hud?.y ?? ""}
        data-area={hud?.areaId ?? ""}
        data-people={hud?.people ?? ""}
        data-others={JSON.stringify(hud?.others ?? [])}
        className="pointer-events-none absolute left-3 top-3 rounded bg-black/60 px-3 py-2 text-xs text-white"
      >
        {hud ? `${hud.zone} · ${hud.people} here` : "Loading…"}
      </div>
      <button
        onClick={() => void room.leave()}
        className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded bg-black/70 px-4 py-2 text-sm text-white"
      >
        Leave
      </button>
    </div>
  );
}
