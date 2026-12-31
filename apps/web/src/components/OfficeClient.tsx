"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Client, type Room } from "@colyseus/sdk";
import {
  AVATAR_COUNT,
  AVATAR_FRAMES,
  DEMO_BOT,
  EMPTY_LAYOUT_CONFIG,
  MAX_NAME_LENGTH,
  MSG,
  OfficeState,
  RECONNECT_WINDOW_S,
  type ChatHistoryPayload,
  type ChatRecord,
  type FloorTheme,
  type IdlePayload,
  type JoinOptions,
  type LayoutConfig,
  type MemberProfile,
  type OfficeConfigPayload,
  type ProfileUpdatedPayload,
  type PublicTeamInfo,
  type RemovedPayload,
  type ServerErrorPayload,
  type Status,
  type TemplateId,
} from "@nearspace/shared";
import { ChatPeoplePanel, type PersonItem } from "@/components/ChatPeoplePanel";
import { DeviceCheck } from "@/components/DeviceCheck";
import { ManageOfficeModal } from "@/components/ManageOfficeModal";
import { ProfileModal } from "@/components/ProfileModal";
import { ScreenShareView } from "@/components/ScreenShareView";
import { SmallScreenGuard } from "@/components/SmallScreenGuard";
import { VideoTiles } from "@/components/VideoTiles";
import { createBus, type GameBus, type HudInfo } from "@/game/events";
import { getPublicEnv, realtimeHttpBaseUrl } from "@/lib/env";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { MediaController, type MediaSnapshot } from "@/media/MediaController";
import { DemoBotAudio, computeDemoBotVolume } from "@/media/demoBotAudio";
import type { InitialMediaPrefs } from "@/media/deviceCheck";

const MAIN_OFFICE_ID = "main";
const ACTIVITY_HEARTBEAT_MS = 15_000;

const EMPTY_MEDIA: MediaSnapshot = {
  connection: "idle",
  errorMessage: null,
  deviceNotice: null,
  shareError: null,
  areaId: "open",
  canPublish: true,
  micEnabled: false,
  camEnabled: false,
  isSharing: false,
  activeShare: null,
  audioPlaybackBlocked: false,
  localVideoTrack: null,
  remoteTiles: [],
  hearYou: [],
};

interface ResolvedOffice {
  officeId: string;
  roomId: string;
  name: string;
  isDemo: boolean;
  templateId?: TemplateId;
  floorTheme?: FloorTheme;
  maxPeople?: number;
  layoutConfig?: LayoutConfig;
  authRequired: boolean;
  teams?: PublicTeamInfo[];
  rememberedMember?: MemberProfile | null;
  isBlocked?: boolean;
}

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
      teamId: string | null;
      isAnonymous: boolean;
    }
  | { kind: "error"; message: string; isFull?: boolean }
  | { kind: "removed"; reason: string }
  | { kind: "idle"; reason: string }
  | { kind: "left" };

function AvatarPreview({ id, size = 48 }: { id: number; size?: number }) {
  const scale = size / 32;
  return (
    <span
      aria-hidden
      style={{
        display: "inline-block",
        width: size,
        height: size,
        backgroundImage: "url(/assets/avatars-v2.png)",
        backgroundSize: `${AVATAR_COUNT * AVATAR_FRAMES * 32 * scale}px ${4 * 32 * scale}px`,
        backgroundPosition: `${-id * AVATAR_FRAMES * 32 * scale}px 0`,
        imageRendering: "pixelated",
      }}
    />
  );
}

interface OfficeClientProps {
  /** When omitted, uses the local dev `main` room (/play). */
  inviteCode?: string;
}

export function OfficeClient({ inviteCode }: OfficeClientProps) {
  const [resolved, setResolved] = useState<ResolvedOffice | null>(
    inviteCode
      ? null
      : {
          officeId: MAIN_OFFICE_ID,
          roomId: MAIN_OFFICE_ID,
          name: "Nearspace",
          isDemo: false,
          authRequired: false,
        },
  );
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [name, setName] = useState("");
  const [avatarId, setAvatarId] = useState(0);
  const [teamId, setTeamId] = useState<string>("");
  const [teamSlugFromUrl, setTeamSlugFromUrl] = useState<string | undefined>(undefined);
  const [teamTokenFromUrl, setTeamTokenFromUrl] = useState<string | undefined>(undefined);
  const [editingRemembered, setEditingRemembered] = useState(false);
  const [restrictedTeamNotice, setRestrictedTeamNotice] = useState<string | null>(null);
  const [mediaPrefs, setMediaPrefs] = useState<InitialMediaPrefs>({
    micEnabled: true,
    camEnabled: true,
  });

  useEffect(() => {
    if (!inviteCode) return;
    let cancelled = false;
    const env = getPublicEnv();
    const httpBase = realtimeHttpBaseUrl(env.NEXT_PUBLIC_REALTIME_URL);
    const params = new URLSearchParams(window.location.search);
    const slugParam = params.get("team") ?? undefined;
    const tokenParam = params.get("teamToken") ?? undefined;

    const load = async () => {
      const headers: Record<string, string> = {};
      const supabase = createBrowserSupabase();
      if (supabase) {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData.session?.access_token) {
          headers.Authorization = `Bearer ${sessionData.session.access_token}`;
        }
      }
      const res = await fetch(`${httpBase}/offices/${encodeURIComponent(inviteCode)}`, {
        headers,
      });
      if (cancelled) return;
      if (!res.ok) {
        setInviteError(
          res.status === 404
            ? "This invite link is invalid or has been reset by the owner."
            : "Could not load this office. Please check the link and try again.",
        );
        return;
      }
      const data = (await res.json()) as ResolvedOffice;
      setTeamSlugFromUrl(slugParam);
      setTeamTokenFromUrl(tokenParam);
      if (data.isBlocked) {
        setPhase({ kind: "removed", reason: "You have been removed from this office." });
        setResolved(data);
        return;
      }
      if (data.rememberedMember) {
        setName(data.rememberedMember.displayName);
        setAvatarId(data.rememberedMember.avatarId);
        setTeamId(data.rememberedMember.teamId ?? "");
      } else if (slugParam && data.teams) {
        const matched = data.teams.find((t) => t.slug === slugParam);
        if (matched && matched.accessMode === "everyone") {
          setTeamId(matched.id);
        } else if (matched && matched.accessMode === "team_only" && tokenParam) {
          setTeamId(matched.id);
        } else if (matched && matched.accessMode === "team_only") {
          setRestrictedTeamNotice(
            `${matched.name} is invite-only. Pick an open team or ask the owner for access.`,
          );
        }
      }
      setResolved(data);
    };

    void load().catch(() => {
      if (!cancelled) {
        setInviteError("Could not reach the office server. Please try again in a moment.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [inviteCode]);

  const onLeft = useCallback(() => setPhase({ kind: "left" }), []);
  const onRemoved = useCallback((reason: string) => setPhase({ kind: "removed", reason }), []);
  const onIdle = useCallback((reason: string) => setPhase({ kind: "idle", reason }), []);

  const performJoin = useCallback(async () => {
    if (!resolved) return;
    setPhase({ kind: "connecting" });
    const env = getPublicEnv();
    const trimmed = name.trim();
    if (!trimmed) {
      setPhase({ kind: "form" });
      return;
    }

    let accessToken: string | undefined;
    let isAnonymous = true;
    if (resolved.authRequired) {
      const supabase = createBrowserSupabase();
      if (!supabase) {
        setPhase({
          kind: "error",
          message: "Supabase is not configured in apps/web/.env.local.",
        });
        return;
      }
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        accessToken = sessionData.session.access_token;
        isAnonymous = Boolean(sessionData.session.user.is_anonymous);
      } else {
        const { data: anonData, error: anonError } = await supabase.auth.signInAnonymously();
        if (anonError || !anonData.session) {
          setPhase({
            kind: "error",
            message:
              anonError?.message ??
              "Anonymous sign-in failed. Enable Anonymous Sign-Ins in Supabase Auth.",
          });
          return;
        }
        accessToken = anonData.session.access_token;
        isAnonymous = true;
      }
    }

    const options: JoinOptions = {
      name: trimmed,
      avatarId,
      ...(accessToken ? { accessToken } : {}),
      ...(inviteCode ? { inviteCode } : {}),
      ...(teamId ? { teamId } : {}),
      ...(teamSlugFromUrl ? { teamSlug: teamSlugFromUrl } : {}),
      ...(teamTokenFromUrl ? { teamInviteToken: teamTokenFromUrl } : {}),
    };
    try {
      const room = await new Client(env.NEXT_PUBLIC_REALTIME_URL).joinById<OfficeState>(
        resolved.roomId,
        options,
        OfficeState,
      );
      // Configure automatic reconnection covering the server's 30 s drop window.
      room.reconnection.enabled = true;
      room.reconnection.minUptime = 0;
      room.reconnection.delay = 500;
      room.reconnection.minDelay = 500;
      room.reconnection.maxDelay = 3000;
      room.reconnection.maxRetries = 20;

      setPhase({
        kind: "in",
        room,
        bus: createBus(),
        prefs: mediaPrefs,
        name: trimmed,
        avatarId,
        teamId: teamId || null,
        isAnonymous,
      });
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Could not connect";
      const isFull = raw.toLowerCase().includes("maxclients") || raw.toLowerCase().includes("full");
      const cap = resolved.maxPeople ?? 30;
      const friendly = raw.includes("blocked")
        ? "You have been removed from this office."
        : raw.includes("invalid_invite")
          ? "This invite link is no longer valid."
          : raw.includes("team_forbidden")
            ? "That team is invite-only. Pick an open team or use a valid team invite link."
            : isFull
              ? `This office is full (${cap} people maximum). Please try again in a few minutes.`
              : raw;
      setPhase({ kind: "error", message: friendly, isFull });
    }
  }, [resolved, name, avatarId, teamId, teamSlugFromUrl, teamTokenFromUrl, inviteCode, mediaPrefs]);

  function join(e: React.FormEvent) {
    e.preventDefault();
    void performJoin();
  }

  // The room is owned here, not in <Office>, so React StrictMode's dev double-mount cannot drop it.
  const room = phase.kind === "in" ? phase.room : null;
  useEffect(() => {
    if (!room) return;
    const handleUnload = () => {
      void room.leave(true);
    };
    window.addEventListener("pagehide", handleUnload);
    window.addEventListener("beforeunload", handleUnload);
    return () => {
      window.removeEventListener("pagehide", handleUnload);
      window.removeEventListener("beforeunload", handleUnload);
      void room.leave(true);
    };
  }, [room]);

  if (inviteError) {
    return (
      <>
        <SmallScreenGuard />
        <main className="mx-auto flex min-h-screen max-w-md flex-col items-start justify-center gap-4 p-6">
          <h1 className="text-2xl font-semibold">Can&apos;t open office</h1>
          <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm">
            {inviteError}
          </p>
          <Link href="/" className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white">
            Back home
          </Link>
        </main>
      </>
    );
  }

  if (!resolved) {
    return (
      <>
        <SmallScreenGuard />
        <main
          role="status"
          className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 p-6 text-sm text-muted"
        >
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-current/25 border-t-accent" />
          <span>Loading office…</span>
        </main>
      </>
    );
  }

  if (phase.kind === "removed") {
    return (
      <>
        <SmallScreenGuard />
        <main className="mx-auto flex min-h-screen max-w-md flex-col items-start justify-center gap-4 p-6">
          <h1 className="text-2xl font-semibold">Removed from {resolved.name}</h1>
          <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm">
            {phase.reason}
          </p>
          <Link href="/" className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white">
            Back home
          </Link>
        </main>
      </>
    );
  }

  if (phase.kind === "idle") {
    return (
      <>
        <SmallScreenGuard />
        <main
          data-testid="idle-screen"
          className="mx-auto flex min-h-screen max-w-md flex-col items-start justify-center gap-4 p-6"
        >
          <h1 className="text-2xl font-semibold">Still there?</h1>
          <p role="status" className="text-sm text-muted">
            {phase.reason}
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              data-testid="rejoin-button"
              onClick={() => void performJoin()}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white"
            >
              Rejoin
            </button>
            <Link
              href="/"
              className="rounded-lg border border-current/25 px-4 py-2 text-sm font-medium hover:bg-current/5"
            >
              Back home
            </Link>
          </div>
        </main>
      </>
    );
  }

  if (phase.kind === "in") {
    return (
      <>
        <SmallScreenGuard />
        <Office
          room={phase.room}
          bus={phase.bus}
          prefs={phase.prefs}
          selfName={phase.name}
          selfAvatarId={phase.avatarId}
          selfTeamId={phase.teamId}
          isAnonymous={phase.isAnonymous}
          inviteCode={inviteCode}
          templateId={resolved.templateId ?? "company"}
          initialFloorTheme={resolved.floorTheme ?? "warm"}
          initialLayoutConfig={resolved.layoutConfig ?? EMPTY_LAYOUT_CONFIG}
          initialTeams={resolved.teams ?? []}
          officeName={resolved.name}
          isDemo={resolved.isDemo}
          onLeft={onLeft}
          onRemoved={onRemoved}
          onIdle={onIdle}
        />
      </>
    );
  }

  const teams = resolved.teams ?? [];
  const showQuickJoin =
    Boolean(resolved.rememberedMember) && !editingRemembered && phase.kind === "form";
  const rememberedTeam = teams.find((t) => t.id === (teamId || resolved.rememberedMember?.teamId));

  return (
    <>
      <SmallScreenGuard />
      <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 p-6">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">{resolved.name}</h1>
            {resolved.isDemo && (
              <span className="rounded bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent">
                Demo
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted">
            {showQuickJoin
              ? "Welcome back — your profile is saved for this office."
              : "Pick your name and avatar, check your mic and camera, then walk in."}
          </p>
        </div>
        {phase.kind === "error" && (
          <div
            role="alert"
            data-testid={phase.isFull ? "office-full" : "join-error"}
            className="rounded-lg border border-red-500/50 bg-red-500/10 p-3 text-sm"
          >
            {phase.message}
          </div>
        )}
        {restrictedTeamNotice && (
          <p
            role="status"
            className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs"
          >
            {restrictedTeamNotice}
          </p>
        )}
        {phase.kind === "left" && (
          <p role="status" className="rounded-lg border border-current/30 p-3 text-sm">
            You left the office.
          </p>
        )}

        {showQuickJoin ? (
          <div data-testid="quick-join-card" className="grid gap-6 md:grid-cols-[1fr_1.1fr]">
            <div className="flex flex-col justify-between gap-5 rounded-xl border border-current/20 p-5">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-current/15 bg-current/5">
                  <AvatarPreview id={avatarId} size={52} />
                </div>
                <div>
                  <p className="text-lg font-semibold">{name}</p>
                  {rememberedTeam && (
                    <span className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-current/15 px-2.5 py-0.5 text-xs">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: rememberedTeam.color }}
                      />
                      {rememberedTeam.name}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="quick-join-button"
                  onClick={() => void performJoin()}
                  className="flex-1 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:opacity-90"
                >
                  Join as {name}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingRemembered(true)}
                  className="rounded-lg border border-current/25 px-4 py-2.5 text-sm hover:bg-current/5"
                >
                  Edit
                </button>
              </div>
            </div>
            <DeviceCheck value={mediaPrefs} onChange={setMediaPrefs} />
          </div>
        ) : (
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
              {teams.length > 0 && (
                <label className="flex flex-col gap-1 text-sm">
                  Team
                  <select
                    value={teamId}
                    onChange={(e) => setTeamId(e.target.value)}
                    className="rounded border border-current/30 bg-bg px-3 py-2 text-sm text-fg"
                  >
                    <option value="">No team (spawn at reception)</option>
                    {teams
                      .filter(
                        (t) =>
                          t.accessMode === "everyone" ||
                          (Boolean(teamTokenFromUrl) && t.slug === teamSlugFromUrl) ||
                          t.id === resolved.rememberedMember?.teamId,
                      )
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                          {t.accessMode === "team_only" ? " (Invite)" : ""}
                        </option>
                      ))}
                  </select>
                </label>
              )}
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
        )}
      </main>
    </>
  );
}

function Office({
  room,
  bus,
  prefs,
  selfName: initialSelfName,
  selfAvatarId: initialSelfAvatarId,
  selfTeamId: initialSelfTeamId,
  isAnonymous,
  inviteCode,
  templateId: initialTemplateId,
  initialFloorTheme,
  initialLayoutConfig,
  initialTeams,
  officeName,
  isDemo,
  onLeft,
  onRemoved,
  onIdle,
}: {
  room: Room<OfficeState>;
  bus: GameBus;
  prefs: InitialMediaPrefs;
  selfName: string;
  selfAvatarId: number;
  selfTeamId: string | null;
  isAnonymous: boolean;
  inviteCode?: string;
  templateId: TemplateId;
  initialFloorTheme: FloorTheme;
  initialLayoutConfig: LayoutConfig;
  initialTeams: PublicTeamInfo[];
  officeName: string;
  isDemo: boolean;
  onLeft: () => void;
  onRemoved: (reason: string) => void;
  onIdle: (reason: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<MediaController | null>(null);
  const botAudioRef = useRef<DemoBotAudio | null>(null);
  const botConnectedRef = useRef(false);
  const statusRef = useRef<Status>("free");
  const kickedRef = useRef(false);
  const [hud, setHud] = useState<HudInfo | null>(null);
  const [media, setMedia] = useState<MediaSnapshot>(EMPTY_MEDIA);
  const [panelOpen, setPanelOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [selfName, setSelfName] = useState(initialSelfName);
  const [selfAvatarId, setSelfAvatarId] = useState(initialSelfAvatarId);
  const [selfTeamId, setSelfTeamId] = useState<string | null>(initialSelfTeamId);
  const [templateId, setTemplateId] = useState<TemplateId>(initialTemplateId);
  const [teams, setTeams] = useState<PublicTeamInfo[]>(initialTeams);
  const [layoutConfig, setLayoutConfig] = useState<LayoutConfig>(initialLayoutConfig);
  const [status, setStatus] = useState<Status>("free");
  const [floorTheme, setFloorTheme] = useState<FloorTheme>(initialFloorTheme);
  const [officeMessages, setOfficeMessages] = useState<ChatRecord[]>([]);
  const [areaMessages, setAreaMessages] = useState<ChatRecord[]>([]);
  const [chatError, setChatError] = useState<string | null>(null);
  const [people, setPeople] = useState<PersonItem[]>([]);
  const [selfIsOwner, setSelfIsOwner] = useState(false);
  const [removedSomeone, setRemovedSomeone] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [reconnectLeftS, setReconnectLeftS] = useState(RECONNECT_WINDOW_S);
  const [botState, setBotState] = useState<{ connected: boolean; volume: number; muted: boolean }>({
    connected: false,
    volume: 0,
    muted: false,
  });

  // Send throttled activity heartbeats on user input so reading/clicking keeps the session alive.
  useEffect(() => {
    let lastSent = 0;
    const ping = () => {
      const now = Date.now();
      if (now - lastSent < ACTIVITY_HEARTBEAT_MS) return;
      lastSent = now;
      room.send(MSG.activity, {});
    };
    window.addEventListener("keydown", ping, { passive: true });
    window.addEventListener("pointerdown", ping, { passive: true });
    window.addEventListener("wheel", ping, { passive: true });
    return () => {
      window.removeEventListener("keydown", ping);
      window.removeEventListener("pointerdown", ping);
      window.removeEventListener("wheel", ping);
    };
  }, [room]);

  // Countdown while reconnecting.
  useEffect(() => {
    if (!reconnecting) return;
    const t = setInterval(() => {
      setReconnectLeftS((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [reconnecting]);

  useEffect(() => {
    if (!isDemo) return;
    const audio = new DemoBotAudio();
    botAudioRef.current = audio;
    const unlock = () => {
      audio.unlock();
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      audio.destroy();
      botAudioRef.current = null;
      botConnectedRef.current = false;
    };
  }, [isDemo]);

  useEffect(() => {
    let game: { destroy: (removeCanvas: boolean) => void } | undefined;
    let cancelled = false;
    const offHud = bus.on("hud", (next) => {
      setHud(next);
      if (isDemo) {
        const dist = Math.hypot(next.x - DEMO_BOT.x, next.y - DEMO_BOT.y);
        const res = computeDemoBotVolume(
          dist,
          botConnectedRef.current,
          next.areaId,
          statusRef.current,
        );
        botConnectedRef.current = res.connected;
        botAudioRef.current?.setVolume(res.volume);
        setBotState((prev) =>
          prev.connected === res.connected && Math.abs(prev.volume - res.volume) < 0.02
            ? prev
            : { ...prev, connected: res.connected, volume: res.volume },
        );
      }
    });

    const handleDrop = () => {
      if (kickedRef.current) return;
      setReconnecting(true);
      setReconnectLeftS(RECONNECT_WINDOW_S);
    };
    const handleReconnect = () => {
      setReconnecting(false);
      setReconnectLeftS(RECONNECT_WINDOW_S);
      bus.emit("reconnected", undefined);
      mediaRef.current?.handleNetworkReconnect();
    };
    const handleLeave = () => {
      setReconnecting(false);
      if (!kickedRef.current) onLeft();
    };
    room.onDrop(handleDrop);
    room.onReconnect(handleReconnect);
    room.onLeave(handleLeave);

    const offHistory = room.onMessage(MSG.chatHistory, (payload: ChatHistoryPayload) => {
      if (payload.scope === "office") setOfficeMessages(payload.messages);
      else setAreaMessages(payload.messages);
    });
    const offChatNew = room.onMessage(MSG.chatNew, (msg: ChatRecord) => {
      setChatError(null);
      if (msg.areaId === "office") {
        setOfficeMessages((prev) => [...prev.slice(-199), msg]);
      } else {
        setAreaMessages((prev) => [...prev.slice(-199), msg]);
      }
    });
    const offError = room.onMessage(MSG.error, (err: ServerErrorPayload) => {
      if (err.code === "team_forbidden") {
        setProfileError(err.message);
      } else if (err.scope === "chat" || err.scope === "room") {
        setChatError(err.message);
      }
    });
    const offProfile = room.onMessage(MSG.profileUpdated, (u: ProfileUpdatedPayload) => {
      setSelfName(u.name);
      setSelfAvatarId(u.avatarId);
      setSelfTeamId(u.teamId);
      setProfileError(null);
      setProfileOpen(false);
    });
    const offConfig = room.onMessage(MSG.officeConfig, (cfg: OfficeConfigPayload) => {
      setTemplateId(cfg.templateId);
      setTeams(cfg.teams);
      setLayoutConfig(cfg.layoutConfig);
      bus.emit("officeConfig", cfg);
    });
    const offRemoved = room.onMessage(MSG.removed, (p: RemovedPayload) => {
      kickedRef.current = true;
      onRemoved(p.reason);
    });
    const offIdle = room.onMessage(MSG.idle, (p: IdlePayload) => {
      kickedRef.current = true;
      onIdle(p.reason);
    });

    const syncPeople = () => {
      const list: PersonItem[] = [];
      for (const [id, p] of room.state.players.entries()) {
        list.push({
          sessionId: id,
          name: p.name,
          avatarId: p.avatarId,
          status: p.status,
          areaId: p.areaId,
          teamId: p.teamId,
          x: p.x,
          y: p.y,
          isOwner: p.isOwner,
          isSpeaker: p.isSpeaker,
          isSelf: id === room.sessionId,
        });
        if (id === room.sessionId) setSelfIsOwner(p.isOwner);
      }
      setPeople(list);
    };
    const peopleTimer = setInterval(syncPeople, 400);
    syncPeople();

    // Phaser touches `window` when imported, so load it only in the browser.
    void import("@/game/createGame").then(({ createGame }) => {
      if (cancelled || !host.current) return;
      game = createGame(host.current, {
        room,
        bus,
        isDemo,
        officeName,
        floorTheme: initialFloorTheme,
        templateId: initialTemplateId,
        teams: initialTeams,
        layoutConfig: initialLayoutConfig,
      });
    });
    return () => {
      cancelled = true;
      clearInterval(peopleTimer);
      room.onDrop.remove(handleDrop);
      room.onReconnect.remove(handleReconnect);
      room.onLeave.remove(handleLeave);
      offHud();
      offHistory();
      offChatNew();
      offError();
      offProfile();
      offConfig();
      offRemoved();
      offIdle();
      game?.destroy(true);
    };
  }, [
    room,
    bus,
    isDemo,
    officeName,
    initialFloorTheme,
    initialTemplateId,
    initialTeams,
    initialLayoutConfig,
    onLeft,
    onRemoved,
    onIdle,
  ]);

  useEffect(() => {
    const controller = new MediaController(room, prefs, setMedia);
    mediaRef.current = controller;
    return () => {
      controller.destroy();
      mediaRef.current = null;
    };
  }, [room, prefs]);

  function changeStatus(next: Status) {
    statusRef.current = next;
    setStatus(next);
    room.send(MSG.status, { status: next });
    if (isDemo && next === "busy") {
      botConnectedRef.current = false;
      botAudioRef.current?.setVolume(0);
      setBotState((prev) => ({ ...prev, connected: false, volume: 0 }));
    }
  }

  function toggleBotMute() {
    const audio = botAudioRef.current;
    if (!audio) return;
    audio.unlock();
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    setBotState((prev) => ({ ...prev, muted: nextMuted }));
  }

  function sendChat(scope: "office" | "area", body: string) {
    room.send(MSG.chat, { scope, body });
  }

  function removePerson(sessionId: string) {
    room.send(MSG.ownerRemove, { sessionId });
    setRemovedSomeone(true);
  }

  const hearText = (() => {
    if (media.connection === "quiet") return "Focus Zone · Quiet (audio paused)";
    if (media.connection === "connected" && !media.canPublish) {
      return "Town Hall · Listening (speakers only)";
    }
    if (status === "busy") return "Busy · proximity paused";
    const inPrivate = (hud?.areaId ?? "open") !== "open";
    if (media.hearYou.length === 0) {
      if (isDemo && botState.connected) {
        return `Hearing ${DEMO_BOT.name} (${Math.round(botState.volume * 100)}%)`;
      }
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
              {hud ? `${officeName} · ${hud.zone} · ${hud.people} here` : "Loading…"}
            </div>
            <div
              data-testid="audience"
              className={`rounded-lg px-3 py-1 text-xs backdrop-blur ${
                status === "busy"
                  ? "bg-red-800/85 text-white"
                  : media.hearYou.length > 0 && media.micEnabled
                    ? "bg-emerald-700/90 text-white"
                    : "bg-black/65 text-white/90"
              }`}
            >
              {hearText}
            </div>
          </div>

          <div className="flex min-w-0 flex-1 justify-center">
            <VideoTiles
              selfName={selfName}
              selfAvatarId={selfAvatarId}
              micEnabled={media.micEnabled}
              localVideoTrack={media.localVideoTrack}
              remoteTiles={media.remoteTiles}
              demoBotTile={
                isDemo && botState.connected
                  ? {
                      name: DEMO_BOT.name,
                      avatarId: DEMO_BOT.avatarId,
                      volume: botState.volume,
                      muted: botState.muted,
                      onToggleMute: toggleBotMute,
                    }
                  : null
              }
            />
          </div>

          <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-1.5">
            <div className="rounded-lg bg-black/70 px-2.5 py-1.5 text-[11px] text-white/90 backdrop-blur">
              Media:{" "}
              <span
                data-testid="media-status"
                className={
                  media.connection === "connected"
                    ? "text-emerald-400"
                    : media.connection === "quiet"
                      ? "text-teal-300"
                      : media.connection === "connecting"
                        ? "text-amber-300"
                        : "text-red-300"
                }
              >
                {media.connection}
              </span>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-black/70 p-1 text-[10px] text-white backdrop-blur">
              {(["warm", "slate", "studio"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  data-testid={`theme-${t}`}
                  onClick={() => {
                    setFloorTheme(t);
                    bus.emit("setFloorTheme", t);
                  }}
                  className={`rounded px-1.5 py-0.5 capitalize ${
                    floorTheme === t ? "bg-accent text-white" : "text-white/75 hover:bg-white/15"
                  }`}
                >
                  {t}
                </button>
              ))}
              <span className="mx-0.5 h-3 w-px bg-white/20" aria-hidden />
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => bus.emit("setZoom", -0.2)}
                className="rounded px-1.5 py-0.5 hover:bg-white/15"
              >
                −
              </button>
              <button
                type="button"
                aria-label="Fit map"
                onClick={() => bus.emit("setZoom", "fit")}
                className="rounded px-1 py-0.5 text-white/80 hover:bg-white/15"
              >
                {hud?.zoom ? `${hud.zoom.toFixed(1)}×` : "Fit"}
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => bus.emit("setZoom", 0.2)}
                className="rounded px-1.5 py-0.5 hover:bg-white/15"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {reconnecting && (
          <div
            role="status"
            data-testid="reconnecting-banner"
            className="pointer-events-auto flex items-center gap-2 rounded-lg border border-amber-400/60 bg-zinc-900/95 px-4 py-2 text-xs text-amber-100 shadow-lg"
          >
            <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-amber-300/30 border-t-amber-300" />
            <span>
              Connection lost — reconnecting… ({reconnectLeftS}s left to restore your spot)
            </span>
          </div>
        )}

        {isDemo && !botState.connected && (hud?.people ?? 1) === 1 && !reconnecting && (
          <div
            data-testid="demo-tip"
            className="pointer-events-auto rounded-lg border border-emerald-400/40 bg-zinc-900/90 px-3 py-1.5 text-xs text-emerald-100 shadow"
          >
            Solo demo: walk up with <strong>W</strong> / <strong>↑</strong> toward{" "}
            <strong>Alex (Demo Bot)</strong> to hear local proximity audio fade in.
          </div>
        )}

        {media.errorMessage && !reconnecting && (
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

      <ChatPeoplePanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        zoneName={hud?.zone ?? "Open floor"}
        areaId={hud?.areaId ?? "open"}
        officeMessages={officeMessages}
        areaMessages={areaMessages}
        chatError={chatError}
        onSendChat={sendChat}
        people={people}
        teams={teams}
        selfIsOwner={selfIsOwner}
        removedSomeone={removedSomeone}
        onRemovePerson={removePerson}
        onWalkToPerson={(p) => bus.emit("walkTo", { x: p.x, y: p.y })}
        onAssignTeam={(sessionId, nextTeamId) =>
          room.send(MSG.ownerAssignTeam, { sessionId, teamId: nextTeamId })
        }
        onSetSpeaker={(sessionId, isSpeaker) =>
          room.send(MSG.ownerSpeakerSet, { sessionId, isSpeaker })
        }
      />

      <ManageOfficeModal
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        inviteCode={inviteCode}
        templateId={templateId}
        teams={teams}
        layoutConfig={layoutConfig}
        onCreateTeam={(input) => room.send(MSG.ownerTeamCreate, input)}
        onUpdateTeam={(input) => room.send(MSG.ownerTeamUpdate, input)}
        onDeleteTeam={(id) => room.send(MSG.ownerTeamDelete, { teamId: id })}
        onUpdateSlot={(input) => room.send(MSG.ownerSlotUpdate, input)}
      />

      <ProfileModal
        key={profileOpen ? `${selfName}-${selfAvatarId}-${selfTeamId ?? ""}` : "closed"}
        open={profileOpen}
        onClose={() => {
          setProfileError(null);
          setProfileOpen(false);
        }}
        name={selfName}
        avatarId={selfAvatarId}
        teamId={selfTeamId}
        teams={teams}
        isAnonymous={isAnonymous}
        isOwner={selfIsOwner}
        error={profileError}
        onSave={(next) => {
          setProfileError(null);
          room.send(MSG.profileUpdate, next);
        }}
      />

      {/* Bottom controls */}
      <div className="pointer-events-auto absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-white/15 bg-zinc-900/85 px-3 py-2 text-xs text-white shadow-lg backdrop-blur">
        <button
          type="button"
          onClick={() => void mediaRef.current?.setMicEnabled(!media.micEnabled)}
          disabled={media.connection !== "connected" || !media.canPublish}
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
          disabled={media.connection !== "connected" || !media.canPublish}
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
            !media.canPublish ||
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
        <select
          aria-label="Your status"
          data-testid="status-select"
          value={status}
          onChange={(e) => changeStatus(e.target.value as Status)}
          className="rounded-lg border border-white/20 bg-zinc-800 px-2 py-2 text-xs text-white"
        >
          <option value="free">Free</option>
          <option value="busy">Busy</option>
          <option value="away">Away</option>
        </select>
        <button
          type="button"
          data-testid="chat-toggle"
          onClick={() => setPanelOpen((o) => !o)}
          aria-pressed={panelOpen}
          className={`rounded-lg px-3 py-2 font-medium ${
            panelOpen ? "bg-accent text-white" : "bg-white/15 text-white hover:bg-white/25"
          }`}
        >
          Chat
        </button>
        <button
          type="button"
          data-testid="profile-toggle"
          onClick={() => setProfileOpen(true)}
          className="rounded-lg bg-white/15 px-3 py-2 font-medium text-white hover:bg-white/25"
        >
          Profile
        </button>
        {selfIsOwner && (
          <button
            type="button"
            data-testid="manage-toggle"
            onClick={() => setManageOpen(true)}
            className="rounded-lg bg-white/15 px-3 py-2 font-medium text-white hover:bg-white/25"
          >
            Manage
          </button>
        )}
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
