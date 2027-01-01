"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Client, type Room } from "@colyseus/sdk";
import {
  ASSETS,
  AVATAR_COUNT,
  AVATAR_FRAMES,
  DEMO_BOT,
  EMPTY_LAYOUT_CONFIG,
  MAX_NAME_LENGTH,
  MSG,
  OBJECT_SPECS,
  OfficeState,
  RECONNECT_WINDOW_S,
  canEnterSlot,
  resolveOfficeSlots,
  slotAt,
  type ChatHistoryPayload,
  type ChatRecord,
  type Emote,
  type FloorTheme,
  type IdlePayload,
  type JoinOptions,
  type KnockIncomingPayload,
  type KnockResultPayload,
  type LayoutConfig,
  type MemberProfile,
  type ObjectDeniedPayload,
  type OfficeConfigPayload,
  type ProfileUpdatedPayload,
  type PublicTeamInfo,
  type RemovedPayload,
  type SeatDeniedPayload,
  type ServerErrorPayload,
  type Status,
  type TemplateId,
  type WaveReceivedPayload,
} from "@nearspace/shared";
import { ChatPeoplePanel, type PersonItem } from "@/components/ChatPeoplePanel";
import { DeviceCheck } from "@/components/DeviceCheck";
import { ManageOfficeModal } from "@/components/ManageOfficeModal";
import { Minimap } from "@/components/Minimap";
import { ProfileModal } from "@/components/ProfileModal";
import { ScreenShareView } from "@/components/ScreenShareView";
import { SmallScreenGuard } from "@/components/SmallScreenGuard";
import { SelfViewTile, VideoTiles } from "@/components/VideoTiles";
import { ArrowLeft, Users } from "lucide-react";
import { Badge, Button, Dialog, Input, Select, ThemeToggle, Toggle } from "@/components/ui";
import { createBus, type GameBus, type HudInfo, type MapContextMenuPayload } from "@/game/events";
import { MapContextMenu, type ContextMenuItem } from "@/components/MapContextMenu";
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
        backgroundImage: `url(${ASSETS.avatars})`,
        backgroundSize: `${AVATAR_FRAMES * 32 * scale}px ${AVATAR_COUNT * 4 * 32 * scale}px`,
        backgroundPosition: `0 ${-id * 4 * 32 * scale}px`,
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
  const [skipJoinNextTime, setSkipJoinNextTime] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("nearspace:skipJoin") === "1";
  });
  const autoJoinedRef = useRef(false);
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

  // Auto-join when a returning member enabled "Skip this page next time"
  useEffect(() => {
    if (
      !autoJoinedRef.current &&
      skipJoinNextTime &&
      phase.kind === "form" &&
      resolved?.rememberedMember &&
      !resolved.isBlocked &&
      name.trim().length > 0
    ) {
      autoJoinedRef.current = true;
      void performJoin();
    }
  }, [skipJoinNextTime, phase.kind, resolved, name, performJoin]);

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

  if (phase.kind === "left") {
    return (
      <>
        <SmallScreenGuard />
        <main className="mx-auto flex min-h-screen max-w-md flex-col items-start justify-center gap-4 p-6">
          <h1 className="text-2xl font-semibold">You left {resolved.name}</h1>
          <p role="status" className="text-sm text-muted">
            You left the office. Your profile is saved if you want to jump back in.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void performJoin()}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90"
            >
              Rejoin
            </button>
            <Link
              href="/dashboard"
              className="rounded-lg border border-current/25 px-4 py-2 text-sm font-medium hover:bg-current/5"
            >
              Dashboard
            </Link>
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

  const teams = resolved.teams ?? [];
  const showQuickJoin =
    Boolean(resolved.rememberedMember) &&
    !editingRemembered &&
    (phase.kind === "form" || phase.kind === "connecting");
  const selectedTeam = teams.find((t) => t.id === (teamId || resolved.rememberedMember?.teamId));
  const availableTeams = teams.filter(
    (t) =>
      t.accessMode === "everyone" ||
      (Boolean(teamTokenFromUrl) && t.slug === teamSlugFromUrl) ||
      t.id === resolved.rememberedMember?.teamId,
  );

  function toggleSkipJoin(next: boolean) {
    setSkipJoinNextTime(next);
    try {
      window.localStorage.setItem("nearspace:skipJoin", next ? "1" : "0");
    } catch {
      // ignore storage quota errors
    }
  }

  return (
    <>
      <SmallScreenGuard />
      <div className="flex min-h-screen flex-col bg-bg text-fg">
        {/* Minimal top bar */}
        <header className="flex items-center justify-between px-5 py-3.5">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            Back home
          </Link>
          <ThemeToggle compact />
        </header>

        {/* Centred, compact Kumospace-style join flow (no large empty card) */}
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 pb-10 pt-2">
          <div className="mb-5 text-center">
            <div className="inline-flex items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">
                You&apos;re joining {resolved.name}
              </h1>
              {resolved.isDemo && <Badge tone="accent">Demo</Badge>}
            </div>
            <p className="mt-1 text-xs text-muted">
              {showQuickJoin
                ? "Welcome back — check your devices or hop straight in."
                : "Check your audio and video before entering."}
            </p>
          </div>

          {phase.kind === "error" && (
            <div
              role="alert"
              data-testid={phase.isFull ? "office-full" : "join-error"}
              className="mb-4 rounded-[var(--radius-md)] border border-danger/40 bg-danger-soft p-3 text-xs text-fg"
            >
              {phase.message}
            </div>
          )}
          {restrictedTeamNotice && (
            <p
              role="status"
              className="mb-4 rounded-[var(--radius-md)] border border-warning/40 bg-warning-soft p-3 text-xs text-fg"
            >
              {restrictedTeamNotice}
            </p>
          )}

          <form
            onSubmit={join}
            data-testid={showQuickJoin ? "quick-join-card" : "join-form"}
            className="flex flex-col gap-4"
          >
            <DeviceCheck
              value={mediaPrefs}
              onChange={setMediaPrefs}
              displayName={name}
              avatarNode={<AvatarPreview id={avatarId} size={64} />}
              teamBadge={
                selectedTeam ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface px-2.5 py-0.5 text-[11px] font-medium text-fg-subtle">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: selectedTeam.color }}
                    />
                    {selectedTeam.name}
                  </span>
                ) : null
              }
              onEditIdentity={() => setEditingRemembered(true)}
            />

            <div>
              <label
                htmlFor="join-display-name"
                className="mb-1.5 block text-xs font-medium text-fg-subtle"
              >
                Name
              </label>
              <Input
                id="join-display-name"
                aria-label="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={MAX_NAME_LENGTH}
                placeholder="Enter your name"
                required
              />
            </div>

            <div className="rounded-[var(--radius-md)] border border-border bg-surface/70 px-3.5 py-2.5">
              <Toggle
                checked={skipJoinNextTime}
                onChange={toggleSkipJoin}
                label="Skip this page next time"
                testId="skip-join-toggle"
              />
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              data-testid={showQuickJoin ? "quick-join-button" : "join-submit-button"}
              loading={phase.kind === "connecting"}
              disabled={phase.kind === "connecting" || name.trim() === ""}
              className="mt-1 w-full"
            >
              {phase.kind === "connecting"
                ? "Connecting…"
                : showQuickJoin
                  ? `Join as ${name}`
                  : "Join office"}
            </Button>
          </form>
        </main>
      </div>

      {/* Compact Edit Avatar & Team dialog */}
      <Dialog
        open={editingRemembered}
        title="Avatar & team"
        description="Choose how you appear on the floor and where you spawn."
        onClose={() => setEditingRemembered(false)}
        testId="edit-identity-dialog"
      >
        <div className="flex flex-col gap-4">
          <fieldset className="grid grid-cols-7 gap-2">
            <legend className="mb-2 text-xs font-medium text-fg-subtle">Avatar</legend>
            {Array.from({ length: AVATAR_COUNT }, (_, i) => (
              <label
                key={i}
                className={`flex cursor-pointer items-center justify-center rounded-[var(--radius-md)] border p-1 transition ${
                  avatarId === i
                    ? "border-accent bg-accent-soft ring-2 ring-accent"
                    : "border-border hover:bg-surface-2"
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
                <AvatarPreview id={i} size={36} />
              </label>
            ))}
          </fieldset>

          {availableTeams.length > 0 && (
            <Select
              label="Team"
              testId="join-team-select"
              value={teamId}
              onChange={setTeamId}
              leftIcon={<Users className="h-4 w-4" aria-hidden />}
              options={[
                { value: "", label: "No team (spawn at reception)" },
                ...availableTeams.map((t) => ({
                  value: t.id,
                  label: `${t.name}${t.accessMode === "team_only" ? " (Invite)" : ""}`,
                })),
              ]}
            />
          )}

          <div className="flex justify-end pt-1">
            <Button variant="primary" onClick={() => setEditingRemembered(false)}>
              Done
            </Button>
          </div>
        </div>
      </Dialog>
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
  const [panelTab, setPanelTab] = useState<"chat" | "people">("chat");
  const [minimapOpen, setMinimapOpen] = useState(true);
  const [profileOpen, setProfileOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [manageSlotId, setManageSlotId] = useState<string | null>(null);
  const [micPickerOpen, setMicPickerOpen] = useState(false);
  const [camPickerOpen, setCamPickerOpen] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeWhiteboard, setActiveWhiteboard] = useState<{
    objectId: string;
    label: string;
  } | null>(null);
  const [whiteboardText, setWhiteboardText] = useState("");
  const [activeTv, setActiveTv] = useState<{ objectId: string; label: string } | null>(null);
  const [activeArcade, setActiveArcade] = useState<{ objectId: string; label: string } | null>(
    null,
  );
  const [arcadeBoard, setArcadeBoard] = useState<{
    cells: string[];
    turn: "X" | "O";
    winner: string | null;
  }>({ cells: Array(9).fill(""), turn: "X", winner: null });
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("nearspace:sfxMuted") === "1";
  });
  const [contextMenu, setContextMenu] = useState<MapContextMenuPayload | null>(null);
  const [spotlightEnabled, setSpotlightEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      const raw = window.localStorage.getItem("nearspace:spotlight");
      if (!raw) return true;
      const parsed = JSON.parse(raw) as { enabled?: boolean };
      return parsed.enabled !== false;
    } catch {
      return true;
    }
  });
  const [spotlightStrength, setSpotlightStrength] = useState<number>(() => {
    if (typeof window === "undefined") return 0.42;
    try {
      const raw = window.localStorage.getItem("nearspace:spotlight");
      if (!raw) return 0.42;
      const parsed = JSON.parse(raw) as { strength?: number };
      return typeof parsed.strength === "number"
        ? Math.max(0.15, Math.min(0.7, parsed.strength))
        : 0.42;
    } catch {
      return 0.42;
    }
  });
  const spotlightInitRef = useRef({ enabled: spotlightEnabled, strength: spotlightStrength });
  const [homeSpot, setHomeSpot] = useState<{ x: number; y: number } | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(`nearspace:homeSpot:${room.roomId}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { x?: number; y?: number };
      return typeof parsed.x === "number" && typeof parsed.y === "number"
        ? { x: parsed.x, y: parsed.y }
        : null;
    } catch {
      return null;
    }
  });
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [incomingKnock, setIncomingKnock] = useState<KnockIncomingPayload | null>(null);
  const [restrictedPrompt, setRestrictedPrompt] = useState<{
    slotId: string;
    slotName: string;
  } | null>(null);
  const [selectedPerson, setSelectedPerson] = useState<{
    sessionId: string;
    name: string;
    x: number;
    y: number;
    areaId: string;
    status: string;
  } | null>(null);
  const [following, setFollowing] = useState<{ sessionId: string; name: string } | null>(null);
  const [handRaised, setHandRaised] = useState(false);
  const [demoTutorialDismissed, setDemoTutorialDismissed] = useState(false);
  const [demoMoved, setDemoMoved] = useState(false);
  const [demoMetBot, setDemoMetBot] = useState(false);
  const [demoOpenedRoom, setDemoOpenedRoom] = useState(false);
  const initialPosRef = useRef<{ x: number; y: number } | null>(null);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>(prefs.audioDeviceId ?? "");
  const [selectedCamId, setSelectedCamId] = useState<string>(prefs.videoDeviceId ?? "");
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
  }, []);

  // Keep live map click-to-select synced with Manage Office side panel.
  useEffect(() => {
    bus.emit("setManageMode", manageOpen);
  }, [bus, manageOpen]);

  useEffect(() => {
    const offSlot = bus.on("slotClicked", ({ slotId }) => {
      setManageSlotId(slotId);
      setManageOpen(true);
      setPanelOpen(false);
    });
    const offPerson = bus.on("personClicked", (person) => {
      setSelectedPerson(person);
    });
    const offFollowStop = bus.on("followStopped", (info) => {
      setFollowing(null);
      if (info.reason === "restricted" && info.slotId && info.slotName) {
        setRestrictedPrompt({ slotId: info.slotId, slotName: info.slotName });
        showToast(`Stopped following — ${info.slotName} is closed.`);
      } else if (info.reason === "left") {
        showToast("Stopped following — they left the office.");
      }
    });
    const offWave = room.onMessage(MSG.waveReceived, (payload: WaveReceivedPayload) => {
      showToast(`${payload.fromName} waved at you 👋`);
    });
    return () => {
      offSlot();
      offPerson();
      offFollowStop();
      offWave();
    };
  }, [bus, room, showToast]);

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
      const selfP = room.state.players.get(room.sessionId);
      setHandRaised(selfP?.emote === "raise_hand");
      if (isDemo) {
        if (!initialPosRef.current) {
          initialPosRef.current = { x: next.x, y: next.y };
        } else if (
          Math.hypot(next.x - initialPosRef.current.x, next.y - initialPosRef.current.y) > 40
        ) {
          setDemoMoved(true);
        }
        if (next.areaId === "room-a" || next.areaId === "room-b") {
          setDemoOpenedRoom(true);
        }
        const dist = Math.hypot(next.x - DEMO_BOT.x, next.y - DEMO_BOT.y);
        const res = computeDemoBotVolume(
          dist,
          botConnectedRef.current,
          next.areaId,
          statusRef.current,
        );
        if (res.connected) setDemoMetBot(true);
        botConnectedRef.current = res.connected;
        botAudioRef.current?.setVolume(res.volume);
        setBotState((prev) =>
          prev.connected === res.connected && Math.abs(prev.volume - res.volume) < 0.02
            ? prev
            : { ...prev, connected: res.connected, volume: res.volume },
        );
      }
    });
    const offRestricted = bus.on("restrictedSlotClicked", (info) => {
      setRestrictedPrompt(info);
    });
    const offContextMenu = bus.on("mapContextMenu", (payload) => {
      setSelectedPerson(null);
      setContextMenu(payload);
    });
    const offOpenWhiteboard = bus.on("openWhiteboard", ({ objectId, label }) => {
      const note = room.state.objects.get(objectId)?.note ?? "";
      setWhiteboardText(note);
      setActiveWhiteboard({ objectId, label });
    });
    const offOpenTv = bus.on("openTv", (info) => {
      setActiveTv(info);
    });
    const offOpenArcade = bus.on("openArcade", (info) => {
      setActiveArcade(info);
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
    const offKnockIn = room.onMessage(MSG.knockIncoming, (payload: KnockIncomingPayload) => {
      setIncomingKnock(payload);
    });
    const offKnockRes = room.onMessage(MSG.knockResult, (payload: KnockResultPayload) => {
      setRestrictedPrompt(null);
      if (payload.status === "admitted") {
        bus.emit("admitSlot", payload.slotId);
      }
      showToast(payload.message);
    });
    const offSeatDenied = room.onMessage(MSG.seatDenied, (payload: SeatDeniedPayload) => {
      if (payload.reason === "taken") {
        showToast(payload.occupantName ? `Seat taken by ${payload.occupantName}` : "Seat taken");
      } else if (payload.reason === "restricted") {
        showToast("You don't have access to that room.");
      } else if (payload.reason === "too_far") {
        showToast("Move closer to take that seat.");
      }
    });
    const offObjDenied = room.onMessage(MSG.objectDenied, (payload: ObjectDeniedPayload) => {
      if (payload.reason === "busy") {
        showToast(
          payload.holderName
            ? `In use by ${payload.holderName}`
            : "Someone is using that right now.",
        );
      } else if (payload.reason === "too_far") {
        showToast("Move closer to use that.");
      } else if (payload.reason === "cooldown") {
        showToast("Give it a moment before using again.");
      }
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
        spotlightEnabled: spotlightInitRef.current.enabled,
        spotlightStrength: spotlightInitRef.current.strength,
      });
    });
    return () => {
      cancelled = true;
      clearInterval(peopleTimer);
      room.onDrop.remove(handleDrop);
      room.onReconnect.remove(handleReconnect);
      room.onLeave.remove(handleLeave);
      offHud();
      offRestricted();
      offContextMenu();
      offOpenWhiteboard();
      offOpenTv();
      offOpenArcade();
      offHistory();
      offChatNew();
      offError();
      offProfile();
      offConfig();
      offKnockIn();
      offKnockRes();
      offSeatDenied();
      offObjDenied();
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
    showToast,
  ]);

  useEffect(() => {
    const controller = new MediaController(room, prefs, setMedia);
    mediaRef.current = controller;
    return () => {
      controller.destroy();
      mediaRef.current = null;
    };
  }, [room, prefs]);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = `${officeName} · Nearspace`;
    return () => {
      document.title = prevTitle;
    };
  }, [officeName]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setAudioInputs(list.filter((d) => d.kind === "audioinput"));
      setVideoInputs(list.filter((d) => d.kind === "videoinput"));
    } catch {
      // Ignore device enumeration failure.
    }
  }, []);

  // Keyboard shortcuts (ignored when typing inside inputs/textareas/selects).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (
        el instanceof HTMLElement &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "m") {
        if (media.connection === "connected" && media.canPublish) {
          const next = !media.micEnabled;
          void mediaRef.current?.setMicEnabled(next);
          showToast(next ? "Microphone on" : "Microphone muted");
        }
      } else if (key === "v") {
        if (media.connection === "connected" && media.canPublish) {
          const next = !media.camEnabled;
          void mediaRef.current?.setCamEnabled(next);
          showToast(next ? "Camera on" : "Camera off");
        }
      } else if (key === "c") {
        setPanelOpen((o) => !o);
      } else if (key === "g") {
        setMinimapOpen((o) => !o);
      } else if (e.key === "?") {
        setShortcutsOpen((o) => !o);
      } else if (e.key === "Escape") {
        setMicPickerOpen(false);
        setCamPickerOpen(false);
        setReactOpen(false);
        setSettingsOpen(false);
        setSelectedPerson(null);
        setShortcutsOpen(false);
        setProfileOpen(false);
        setManageOpen(false);
        setConfirmLeave(false);
        setRestrictedPrompt(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [media.connection, media.canPublish, media.micEnabled, media.camEnabled, showToast]);

  function changeStatus(next: Status) {
    statusRef.current = next;
    setStatus(next);
    room.send(MSG.status, { status: next });
    showToast(`Status set to ${next}`);
    if (isDemo && next === "busy") {
      botConnectedRef.current = false;
      botAudioRef.current?.setVolume(0);
      setBotState((prev) => ({ ...prev, connected: false, volume: 0 }));
    }
  }

  useEffect(() => {
    bus.emit("setSpotlight", { enabled: spotlightEnabled, strength: spotlightStrength });
    try {
      window.localStorage.setItem(
        "nearspace:spotlight",
        JSON.stringify({ enabled: spotlightEnabled, strength: spotlightStrength }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [bus, spotlightEnabled, spotlightStrength]);

  function saveHomeSpot(x: number, y: number) {
    const next = { x: Math.round(x), y: Math.round(y) };
    setHomeSpot(next);
    try {
      window.localStorage.setItem(`nearspace:homeSpot:${room.roomId}`, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    showToast("Saved as your home spot.");
  }

  function goToHomeSpot() {
    if (homeSpot) {
      bus.emit("walkTo", homeSpot);
      showToast("Walking to your home spot");
      return;
    }
    const slots = resolveOfficeSlots(templateId, layoutConfig, teams);
    const teamSlot = selfTeamId ? slots.find((s) => s.teamId === selfTeamId) : null;
    if (teamSlot) {
      bus.emit("walkTo", { x: teamSlot.spawnX, y: teamSlot.spawnY });
      showToast(`Walking to ${teamSlot.name}`);
      return;
    }
    const rec = slots.find((s) => s.spaceType === "reception");
    if (layoutConfig.entryPoint) {
      bus.emit("walkTo", layoutConfig.entryPoint);
      showToast("Walking to office entry");
    } else if (rec) {
      bus.emit("walkTo", { x: rec.spawnX, y: rec.spawnY });
      showToast("Walking to Reception");
    }
  }

  // Sync SFX mute setting to Phaser sound engine
  useEffect(() => {
    bus.emit("setSfxMuted", sfxMuted);
    try {
      window.localStorage.setItem("nearspace:sfxMuted", sfxMuted ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  }, [bus, sfxMuted]);

  // Keep open two-player Arcade Tic-Tac-Toe board synced with live room state
  useEffect(() => {
    if (!activeArcade) return;
    const syncBoard = () => {
      const raw = room.state.objects.get(activeArcade.objectId)?.note;
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as {
          cells?: string[];
          turn?: "X" | "O";
          winner?: string | null;
        };
        if (Array.isArray(parsed.cells) && parsed.cells.length === 9) {
          setArcadeBoard({
            cells: parsed.cells,
            turn: parsed.turn === "O" ? "O" : "X",
            winner: parsed.winner ?? null,
          });
        }
      } catch {
        // ignore invalid json
      }
    };
    syncBoard();
    const id = setInterval(syncBoard, 250);
    return () => clearInterval(id);
  }, [activeArcade, room]);

  function playArcadeCell(idx: number) {
    if (!activeArcade || arcadeBoard.winner || arcadeBoard.cells[idx]) return;
    const nextCells = [...arcadeBoard.cells];
    nextCells[idx] = arcadeBoard.turn;
    const lines = [
      [0, 1, 2],
      [3, 4, 5],
      [6, 7, 8],
      [0, 3, 6],
      [1, 4, 7],
      [2, 5, 8],
      [0, 4, 8],
      [2, 4, 6],
    ];
    let winner: string | null = null;
    for (const [a, b, c] of lines) {
      if (nextCells[a!] && nextCells[a!] === nextCells[b!] && nextCells[a!] === nextCells[c!]) {
        winner = nextCells[a!]!;
        break;
      }
    }
    if (!winner && nextCells.every(Boolean)) winner = "Draw";
    const nextState = {
      cells: nextCells,
      turn: arcadeBoard.turn === "X" ? ("O" as const) : ("X" as const),
      winner,
    };
    setArcadeBoard(nextState);
    room.send(MSG.objectInteract, {
      objectId: activeArcade.objectId,
      action: "update_note",
      payload: JSON.stringify(nextState),
    });
  }

  function resetArcade() {
    if (!activeArcade) return;
    const fresh = { cells: Array(9).fill("") as string[], turn: "X" as const, winner: null };
    setArcadeBoard(fresh);
    room.send(MSG.objectInteract, {
      objectId: activeArcade.objectId,
      action: "update_note",
      payload: JSON.stringify(fresh),
    });
  }

  // Keep open shared whiteboard text synced with live room state
  useEffect(() => {
    if (!activeWhiteboard) return;
    const id = setInterval(() => {
      const remote = room.state.objects.get(activeWhiteboard.objectId)?.note;
      if (typeof remote === "string") {
        setWhiteboardText((cur) => (cur === remote ? cur : remote));
      }
    }, 350);
    return () => clearInterval(id);
  }, [activeWhiteboard, room]);

  function getContextMenuSpec(payload: MapContextMenuPayload): {
    title: string;
    subtitle?: string;
    items: Omit<ContextMenuItem, "onSelect">[];
  } {
    const { target } = payload;
    if (target.kind === "person") {
      return {
        title: target.name,
        subtitle: `Status: ${target.status}`,
        items: [
          { id: "walk-to", label: `Walk to ${target.name}` },
          {
            id: "follow",
            label: following?.sessionId === target.sessionId ? "Stop following" : "Follow",
          },
          { id: "wave", label: "Wave", hint: "👋" },
          { id: "message", label: "Message" },
        ],
      };
    }

    if (target.kind === "seat") {
      if (target.isSelf) {
        return {
          title: "Your seat",
          items: [{ id: "stand-up", label: "Stand up", hint: "E" }],
        };
      }
      if (target.occupantSessionId) {
        return {
          title: "Seat",
          items: [
            {
              id: "seat-taken",
              label: target.occupantName ? `Taken by ${target.occupantName}` : "Seat taken",
              disabled: true,
            },
          ],
        };
      }
      return {
        title: "Seat",
        items: [{ id: "take-seat", label: "Take seat", hint: "E" }],
      };
    }

    if (target.kind === "object") {
      if (target.lockedByName) {
        return {
          title: target.label,
          items: [
            {
              id: "obj-busy",
              label: `In use by ${target.lockedByName}`,
              disabled: true,
            },
          ],
        };
      }
      const spec = OBJECT_SPECS[target.objectKind];
      return {
        title: target.label,
        subtitle:
          target.objectKind === "lamp"
            ? target.toggled
              ? "Currently on"
              : "Currently off"
            : undefined,
        items: spec.actions.map((a) => ({
          id: `obj:${a.id}`,
          label: a.label,
          hint: a.hint,
        })),
      };
    }

    if (target.kind === "door") {
      if (target.canEnter) {
        return {
          title: target.slotName,
          items: [{ id: "open-door", label: "Open & walk in" }],
        };
      }
      return {
        title: target.slotName,
        subtitle: target.reason,
        items: [{ id: "knock-door", label: "Knock" }],
      };
    }

    const floorItems: Omit<ContextMenuItem, "onSelect">[] = [];
    if (target.walkable) {
      floorItems.push(
        { id: "go-here", label: "Go here" },
        { id: "set-home", label: "Set as my home spot" },
      );
      if (selfIsOwner) {
        floorItems.push({ id: "set-entry", label: "Set office entry", hint: "Owner" });
      }
    } else {
      floorItems.push({ id: "blocked", label: "Can't walk here", disabled: true });
    }
    return { title: "Office floor", items: floorItems };
  }

  function handleContextMenuAction(payload: MapContextMenuPayload, actionId: string) {
    const { target } = payload;
    if (target.kind === "person") {
      if (actionId === "walk-to") {
        bus.emit("walkTo", { x: target.x, y: target.y });
        showToast(`Walking to ${target.name}`);
      } else if (actionId === "follow") {
        if (following?.sessionId === target.sessionId) {
          setFollowing(null);
          bus.emit("followPerson", null);
          showToast(`Stopped following ${target.name}`);
        } else {
          setFollowing({ sessionId: target.sessionId, name: target.name });
          bus.emit("followPerson", target.sessionId);
          showToast(`Following ${target.name}`);
        }
      } else if (actionId === "wave") {
        room.send(MSG.emote, { emote: "wave", targetSessionId: target.sessionId });
        showToast(`Waved at ${target.name}`);
      } else if (actionId === "message") {
        setPanelTab("chat");
        setPanelOpen(true);
      }
      return;
    }
    if (target.kind === "seat") {
      if (actionId === "stand-up") bus.emit("leaveSeat", undefined);
      else if (actionId === "take-seat") bus.emit("claimSeat", target.seatId);
      return;
    }
    if (target.kind === "object") {
      if (actionId.startsWith("obj:")) {
        const act = actionId.slice(4);
        bus.emit("interactObject", { objectId: target.objectId, action: act });
      }
      return;
    }
    if (target.kind === "door") {
      if (actionId === "open-door") {
        bus.emit("walkTo", { x: target.x, y: target.y });
        showToast(`Walking into ${target.slotName}`);
      } else if (actionId === "knock-door") {
        room.send(MSG.knockRequest, { slotId: target.slotId });
        showToast(`Knocked on ${target.slotName}`);
      }
      return;
    }
    if (target.kind === "floor") {
      if (actionId === "go-here") {
        bus.emit("walkTo", { x: target.x, y: target.y });
      } else if (actionId === "set-home") {
        saveHomeSpot(target.x, target.y);
      } else if (actionId === "set-entry") {
        room.send(MSG.ownerEntrySet, { x: target.x, y: target.y });
        showToast("Updated office entry point.");
      }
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

  const areaLabelMap = (() => {
    const map: Record<string, string> = { open: "Open floor" };
    for (const s of resolveOfficeSlots(templateId, layoutConfig, teams)) {
      map[s.id] = s.name;
      if (s.areaId !== "open") map[s.areaId] = s.name;
    }
    return map;
  })();

  const mediaDisabledReason =
    media.connection === "quiet"
      ? "Audio and video are paused inside a Focus Zone."
      : media.connection === "connecting"
        ? "Connecting to audio and video…"
        : media.connection !== "connected"
          ? "Audio and video are currently unavailable."
          : !media.canPublish
            ? "Town Hall is speakers-only — ask the owner to designate you as a speaker."
            : null;

  const shareDisabledReason =
    mediaDisabledReason ??
    (media.activeShare !== null && !media.activeShare.isSelf
      ? `${media.activeShare.name} is already sharing in this area.`
      : null);

  const hearText = (() => {
    if (media.connection === "quiet") return "Focus Zone · Quiet (audio paused)";
    if (media.connection === "connected" && !media.canPublish) {
      return "Town Hall · Listening (speakers only)";
    }
    if (status === "busy") return "Busy · proximity paused";
    const inPrivate = (hud?.areaId ?? "open") !== "open";
    if (media.hearYou.length === 0) {
      if (isDemo && botState.connected) {
        return botState.muted
          ? `${DEMO_BOT.name} · Muted`
          : `Hearing ${DEMO_BOT.name} (${Math.round(botState.volume * 100)}%)`;
      }
      return inPrivate ? "Alone in this room" : "No one nearby";
    }
    const names = media.hearYou.map((h) => h.name).join(", ");
    return inPrivate ? `Room hears you: ${names}` : `Can hear you: ${names}`;
  })();

  const demoStep = !demoMoved ? 1 : !demoMetBot ? 2 : !demoOpenedRoom ? 3 : 4;
  const showDemoTutorial = isDemo && !demoTutorialDismissed && demoStep <= 3 && !reconnecting;

  const selectedPersonBlockedSlot = (() => {
    if (!selectedPerson) return null;
    const slots = resolveOfficeSlots(templateId, layoutConfig, teams);
    const personSlot = slotAt(slots, selectedPerson.x, selectedPerson.y);
    return personSlot && !canEnterSlot(personSlot, { isOwner: selfIsOwner, teamId: selfTeamId })
      ? personSlot
      : null;
  })();

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-zinc-950 text-white">
      {/* Full-bleed map canvas */}
      <div className="fixed inset-0">
        <div ref={host} className="absolute inset-0" data-testid="game" />

        {/* Top-left floating office & area pill (no permanent banner strip) */}
        <div className="pointer-events-none fixed left-4 top-4 z-20 flex max-w-[min(56vw,460px)] flex-wrap items-center gap-2">
          <div
            data-testid="hud"
            data-x={hud?.x ?? ""}
            data-y={hud?.y ?? ""}
            data-area={hud?.areaId ?? ""}
            data-seat={hud?.seatId ?? ""}
            data-people={hud?.people ?? ""}
            data-others={JSON.stringify(hud?.others ?? [])}
            className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-2xl border border-white/15 bg-zinc-900/90 px-3.5 py-2 text-xs shadow-xl backdrop-blur-md"
          >
            <span className="truncate font-semibold text-white">{officeName}</span>
            <span className="text-white/30" aria-hidden>
              ·
            </span>
            <span className="truncate rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/95">
              {hud ? hud.zone : "Loading…"}
            </span>
            <span className="hidden rounded-md bg-white/10 px-2 py-0.5 text-[11px] text-white/80 sm:inline">
              {hud ? `${hud.people} here` : "…"}
            </span>
            <span
              data-testid="media-status"
              title={`Media: ${media.connection}`}
              className={`h-2 w-2 shrink-0 rounded-full ${
                media.connection === "connected"
                  ? "bg-emerald-400"
                  : media.connection === "quiet"
                    ? "bg-teal-300"
                    : media.connection === "connecting"
                      ? "bg-amber-300"
                      : "bg-red-400"
              }`}
            />
          </div>

          <div
            data-testid="audience"
            className={`pointer-events-auto hidden max-w-xs truncate rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-medium shadow-lg backdrop-blur-md md:inline-block ${
              media.connection === "quiet"
                ? "bg-teal-900/85 text-teal-50"
                : status === "busy"
                  ? "bg-red-900/85 text-white"
                  : media.hearYou.length > 0 && media.micEnabled
                    ? "bg-emerald-800/90 text-white"
                    : "bg-zinc-900/85 text-white/85"
            }`}
          >
            {hearText}
          </div>
        </div>

        {/* Floating remote video tiles — ONLY rendered when someone else or Demo Bot is connected */}
        <div className="pointer-events-none fixed left-1/2 top-4 z-20 -translate-x-1/2">
          <VideoTiles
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

        {/* Movable self-view tile (bottom-right, shifts left past Chat or Manage panel) */}
        <SelfViewTile
          selfName={selfName}
          selfAvatarId={selfAvatarId}
          micEnabled={media.micEnabled}
          camEnabled={media.camEnabled}
          localVideoTrack={media.localVideoTrack}
          rightOffsetPx={manageOpen ? 420 : panelOpen ? 344 : 16}
        />

        {/* Floating status banners & toasts */}
        <div className="pointer-events-none fixed inset-x-0 top-20 z-20 flex flex-col items-center gap-2 px-3">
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

          {showDemoTutorial && (
            <div
              data-testid="demo-tip"
              className="pointer-events-auto flex items-center gap-3 rounded-xl border border-emerald-400/40 bg-zinc-900/95 px-3.5 py-2 text-xs text-emerald-100 shadow-lg"
            >
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                Step {demoStep}/3
              </span>
              <span>
                {demoStep === 1 && (
                  <>
                    Move around using <strong>WASD</strong>, <strong>Arrows</strong>, or{" "}
                    <strong>Click</strong>.
                  </>
                )}
                {demoStep === 2 && (
                  <>
                    Walk up toward <strong>Alex (Demo Bot)</strong> to hear proximity audio fade in.
                  </>
                )}
                {demoStep === 3 && (
                  <>
                    Click <strong>Room A</strong> on the minimap or walk through a glass meeting
                    room door.
                  </>
                )}
              </span>
              <button
                type="button"
                aria-label="Dismiss demo tutorial"
                onClick={() => setDemoTutorialDismissed(true)}
                className="rounded px-1.5 py-0.5 text-white/60 hover:bg-white/10 hover:text-white"
              >
                ×
              </button>
            </div>
          )}

          {handRaised && (
            <div
              role="status"
              data-testid="lower-hand-chip"
              className="pointer-events-auto flex items-center gap-2 rounded-full border border-amber-400/50 bg-zinc-900/95 px-3.5 py-1.5 text-xs text-amber-100 shadow-xl"
            >
              <span>✋ Hand raised</span>
              <button
                type="button"
                onClick={() => {
                  room.send(MSG.emote, { emote: "raise_hand" });
                  setHandRaised(false);
                  showToast("Hand lowered");
                }}
                className="rounded-full bg-amber-500/25 px-2.5 py-0.5 text-[11px] font-medium text-amber-100 hover:bg-amber-500/40"
              >
                Lower hand
              </button>
            </div>
          )}

          {following && (
            <div
              role="status"
              data-testid="following-chip"
              className="pointer-events-auto flex items-center gap-2 rounded-full border border-accent/40 bg-zinc-900/95 px-3.5 py-1.5 text-xs text-white shadow-xl"
            >
              <span>
                Following <strong>{following.name}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setFollowing(null);
                  bus.emit("followPerson", null);
                }}
                className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] hover:bg-white/25"
              >
                Stop
              </button>
            </div>
          )}

          {selectedPerson && (
            <div
              role="dialog"
              aria-label={`Actions for ${selectedPerson.name}`}
              data-testid="person-menu"
              className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-white/15 bg-zinc-900/95 px-3.5 py-2 text-xs text-white shadow-2xl backdrop-blur-md"
            >
              <span className="font-semibold">{selectedPerson.name}</span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] capitalize text-white/75">
                {selectedPerson.status}
              </span>
              <div className="flex items-center gap-1.5">
                {selectedPersonBlockedSlot ? (
                  <button
                    type="button"
                    onClick={() => {
                      room.send(MSG.knockRequest, { slotId: selectedPersonBlockedSlot.id });
                      setSelectedPerson(null);
                    }}
                    className="rounded-lg bg-accent px-2.5 py-1 font-medium text-white hover:opacity-90"
                  >
                    Knock
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        bus.emit("walkTo", { x: selectedPerson.x, y: selectedPerson.y });
                        showToast(`Walking to ${selectedPerson.name}`);
                        setSelectedPerson(null);
                      }}
                      className="rounded-lg bg-white/15 px-2.5 py-1 font-medium hover:bg-white/25"
                    >
                      Walk to
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (following?.sessionId === selectedPerson.sessionId) {
                          setFollowing(null);
                          bus.emit("followPerson", null);
                        } else {
                          setFollowing({
                            sessionId: selectedPerson.sessionId,
                            name: selectedPerson.name,
                          });
                          bus.emit("followPerson", selectedPerson.sessionId);
                          showToast(`Following ${selectedPerson.name}`);
                        }
                        setSelectedPerson(null);
                      }}
                      className="rounded-lg bg-white/15 px-2.5 py-1 font-medium hover:bg-white/25"
                    >
                      {following?.sessionId === selectedPerson.sessionId
                        ? "Stop following"
                        : "Follow"}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    room.send(MSG.emote, {
                      emote: "wave",
                      targetSessionId: selectedPerson.sessionId,
                    });
                    showToast(`Waved at ${selectedPerson.name} 👋`);
                    setSelectedPerson(null);
                  }}
                  className="rounded-lg bg-white/15 px-2.5 py-1 font-medium hover:bg-white/25"
                >
                  Wave 👋
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManageOpen(false);
                    setPanelTab("chat");
                    setPanelOpen(true);
                    setSelectedPerson(null);
                  }}
                  className="rounded-lg bg-white/15 px-2.5 py-1 font-medium hover:bg-white/25"
                >
                  Message
                </button>
                <button
                  type="button"
                  aria-label="Close person menu"
                  onClick={() => setSelectedPerson(null)}
                  className="rounded px-1.5 py-0.5 text-white/60 hover:bg-white/10"
                >
                  ×
                </button>
              </div>
            </div>
          )}

          {incomingKnock && (
            <div
              role="alert"
              data-testid="knock-incoming"
              className="pointer-events-auto flex items-center gap-3 rounded-xl border border-blue-400/50 bg-zinc-900/95 px-4 py-2.5 text-xs text-white shadow-2xl"
            >
              <span>
                <strong>{incomingKnock.fromName}</strong> is knocking on{" "}
                <strong>{incomingKnock.slotName}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  room.send(MSG.knockRespond, { knockId: incomingKnock.knockId, admit: true });
                  setIncomingKnock(null);
                }}
                className="rounded-lg bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-500"
              >
                Admit
              </button>
              <button
                type="button"
                onClick={() => {
                  room.send(MSG.knockRespond, { knockId: incomingKnock.knockId, admit: false });
                  setIncomingKnock(null);
                }}
                className="rounded-lg border border-white/25 px-2.5 py-1 text-white/80 hover:bg-white/10"
              >
                Decline
              </button>
            </div>
          )}

          {restrictedPrompt && (
            <div
              role="status"
              data-testid="knock-prompt"
              className="pointer-events-auto flex items-center gap-3 rounded-xl border border-white/20 bg-zinc-900/95 px-4 py-2 text-xs text-white shadow-2xl"
            >
              <span>
                <strong>{restrictedPrompt.slotName}</strong> is closed.
              </span>
              <button
                type="button"
                onClick={() => {
                  room.send(MSG.knockRequest, { slotId: restrictedPrompt.slotId });
                  setRestrictedPrompt(null);
                }}
                className="rounded-lg bg-accent px-3 py-1 font-medium text-white hover:opacity-90"
              >
                Knock
              </button>
              <button
                type="button"
                aria-label="Close knock prompt"
                onClick={() => setRestrictedPrompt(null)}
                className="rounded px-1.5 py-0.5 text-white/60 hover:bg-white/10"
              >
                ×
              </button>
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

          {toast && (
            <div
              role="status"
              data-testid="toast"
              className="rounded-full border border-white/15 bg-zinc-900/95 px-3.5 py-1.5 text-xs text-white shadow-xl"
            >
              {toast}
            </div>
          )}
        </div>

        {/* Minimap + compact floating Zoom controls (bottom-left) */}
        <div className="pointer-events-none fixed bottom-20 left-4 z-20 flex flex-col items-start gap-2">
          <Minimap
            open={minimapOpen}
            onToggle={() => setMinimapOpen((o) => !o)}
            templateId={templateId}
            teams={teams}
            layoutConfig={layoutConfig}
            selfPos={hud ? { x: hud.x, y: hud.y } : null}
            people={people}
            onJumpToSlot={(slot) => {
              bus.emit("walkTo", { x: slot.spawnX, y: slot.spawnY });
              showToast(`Walking to ${slot.name}`);
            }}
          />
          <div
            aria-label="Map zoom and navigation controls"
            data-testid="map-zoom-controls"
            className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-white/15 bg-zinc-900/90 p-1 text-[11px] text-white shadow-xl backdrop-blur-md"
          >
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => bus.emit("setZoom", -0.2)}
              className="rounded-lg px-2 py-0.5 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              −
            </button>
            <button
              type="button"
              aria-label="Fit map"
              onClick={() => bus.emit("setZoom", "fit")}
              className="rounded-lg px-2 py-0.5 text-white/85 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {hud?.zoom ? `${hud.zoom.toFixed(1)}×` : "Fit"}
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => bus.emit("setZoom", 0.2)}
              className="rounded-lg px-2 py-0.5 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              +
            </button>
            <span className="mx-0.5 h-3.5 w-px bg-white/15" aria-hidden />
            <button
              type="button"
              aria-label="Go to home spot"
              data-testid="btn-home-spot"
              onClick={goToHomeSpot}
              title={homeSpot ? "Walk to your home spot" : "Walk to home / reception"}
              className="rounded-lg px-2 py-0.5 text-white/90 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Home
            </button>
            <button
              type="button"
              aria-label="Find me"
              data-testid="btn-find-me"
              onClick={() => bus.emit("findMe", undefined)}
              title="Center camera on your avatar"
              className="rounded-lg px-2 py-0.5 text-white/90 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Find me
            </button>
          </div>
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
          activeTab={panelTab}
          onTabChange={setPanelTab}
          zoneName={hud?.zone ?? "Open floor"}
          areaId={hud?.areaId ?? "open"}
          officeMessages={officeMessages}
          areaMessages={areaMessages}
          chatError={chatError}
          onSendChat={sendChat}
          people={people}
          teams={teams}
          areaLabelMap={areaLabelMap}
          selfIsOwner={selfIsOwner}
          removedSomeone={removedSomeone}
          onRemovePerson={removePerson}
          onWalkToPerson={(p) => {
            bus.emit("walkTo", { x: p.x, y: p.y });
            showToast(`Walking to ${p.name}`);
          }}
          onAssignTeam={(sessionId, nextTeamId) =>
            room.send(MSG.ownerAssignTeam, { sessionId, teamId: nextTeamId })
          }
          onSetSpeaker={(sessionId, isSpeaker) =>
            room.send(MSG.ownerSpeakerSet, { sessionId, isSpeaker })
          }
        />

        <ManageOfficeModal
          open={manageOpen}
          onClose={() => {
            setManageOpen(false);
            setManageSlotId(null);
          }}
          inviteCode={inviteCode}
          templateId={templateId}
          floorTheme={floorTheme}
          teams={teams}
          layoutConfig={layoutConfig}
          selectedSlotId={manageSlotId}
          onSelectSlot={setManageSlotId}
          onCreateTeam={(input) => {
            room.send(MSG.ownerTeamCreate, input);
            showToast(`Created team ${input.name}`);
          }}
          onUpdateTeam={(input) => room.send(MSG.ownerTeamUpdate, input)}
          onDeleteTeam={(id) => {
            room.send(MSG.ownerTeamDelete, { teamId: id });
            showToast("Team deleted");
          }}
          onUpdateSlot={(input) => {
            room.send(MSG.ownerSlotUpdate, input);
            showToast("Space updated live");
          }}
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
            showToast("Profile updated");
          }}
        />

        {/* Keyboard shortcuts overlay */}
        {shortcutsOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            onClick={() => setShortcutsOpen(false)}
          >
            <div
              className="flex w-full max-w-sm flex-col gap-3 rounded-2xl border border-white/15 bg-zinc-900 p-5 text-xs text-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Keyboard &amp; Mouse Shortcuts</h2>
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(false)}
                  aria-label="Close shortcuts"
                  className="rounded px-2 py-0.5 text-white/70 hover:bg-white/10"
                >
                  ×
                </button>
              </div>
              <ul className="flex flex-col gap-2 text-white/85">
                <li className="flex justify-between">
                  <span>Move avatar</span>
                  <kbd className="rounded bg-white/10 px-1.5 py-0.5">WASD / Arrows / Click</kbd>
                </li>
                <li className="flex justify-between">
                  <span>Explore map</span>
                  <kbd className="rounded bg-white/10 px-1.5 py-0.5">Hold Left-Click + Drag</kbd>
                </li>
                <li className="flex justify-between">
                  <span>Zoom in / out</span>
                  <kbd className="rounded bg-white/10 px-1.5 py-0.5">Scroll Wheel</kbd>
                </li>
                <li className="flex justify-between">
                  <span>Toggle microphone</span>
                  <kbd className="rounded bg-white/10 px-1.5 py-0.5">M</kbd>
                </li>
                <li className="flex justify-between">
                  <span>Toggle camera</span>
                  <kbd className="rounded bg-white/10 px-1.5 py-0.5">V</kbd>
                </li>
                <li className="flex justify-between">
                  <span>Toggle Chat &amp; People</span>
                  <kbd className="rounded bg-white/10 px-1.5 py-0.5">C</kbd>
                </li>
                <li className="flex justify-between">
                  <span>Toggle Minimap</span>
                  <kbd className="rounded bg-white/10 px-1.5 py-0.5">G</kbd>
                </li>
              </ul>
            </div>
          </div>
        )}

        {/* Inline Mic device picker popover */}
        {micPickerOpen && (
          <div
            role="dialog"
            aria-label="Select microphone"
            className="pointer-events-auto fixed bottom-20 left-1/2 z-40 flex w-72 -translate-x-1/2 flex-col gap-2 rounded-2xl border border-white/15 bg-zinc-900/95 p-3.5 text-xs text-white shadow-2xl backdrop-blur-md"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold">Microphone</span>
              <button
                type="button"
                aria-label="Close microphone picker"
                onClick={() => setMicPickerOpen(false)}
                className="rounded px-1.5 py-0.5 text-white/70 hover:bg-white/10"
              >
                ×
              </button>
            </div>
            <select
              aria-label="Microphone device"
              value={selectedMicId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedMicId(id);
                void mediaRef.current?.setAudioDevice(id);
                showToast("Microphone switched");
                setMicPickerOpen(false);
              }}
              className="rounded-lg border border-white/20 bg-zinc-800 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">Default microphone</option>
              {audioInputs.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Microphone ${i + 1}`}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Inline Camera device picker popover */}
        {camPickerOpen && (
          <div
            role="dialog"
            aria-label="Select camera"
            className="pointer-events-auto fixed bottom-20 left-1/2 z-40 flex w-72 -translate-x-1/2 flex-col gap-2 rounded-2xl border border-white/15 bg-zinc-900/95 p-3.5 text-xs text-white shadow-2xl backdrop-blur-md"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold">Camera</span>
              <button
                type="button"
                aria-label="Close camera picker"
                onClick={() => setCamPickerOpen(false)}
                className="rounded px-1.5 py-0.5 text-white/70 hover:bg-white/10"
              >
                ×
              </button>
            </div>
            <select
              aria-label="Camera device"
              value={selectedCamId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedCamId(id);
                void mediaRef.current?.setVideoDevice(id);
                showToast("Camera switched");
                setCamPickerOpen(false);
              }}
              className="rounded-lg border border-white/20 bg-zinc-800 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">Default camera</option>
              {videoInputs.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Quick Reaction popover */}
        {reactOpen && (
          <div
            role="dialog"
            aria-label="Reactions"
            className="pointer-events-auto fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-white/15 bg-zinc-900/95 p-2 text-base shadow-2xl backdrop-blur-md"
          >
            {(
              [
                { emote: "wave", emoji: "👋", label: "Wave" },
                { emote: "clap", emoji: "👏", label: "Clap" },
                { emote: "thumbs_up", emoji: "👍", label: "Thumbs up" },
                { emote: "heart", emoji: "❤️", label: "Heart" },
                {
                  emote: "raise_hand",
                  emoji: "✋",
                  label: handRaised ? "Lower hand" : "Raise hand",
                },
                { emote: "dance", emoji: "💃", label: "Dance" },
              ] as { emote: Emote; emoji: string; label: string }[]
            ).map((r) => (
              <button
                key={r.emote}
                type="button"
                title={r.label}
                aria-label={r.label}
                onClick={() => {
                  const willLower = r.emote === "raise_hand" && handRaised;
                  room.send(MSG.emote, { emote: r.emote });
                  if (r.emote === "raise_hand") {
                    setHandRaised(!willLower);
                    showToast(
                      willLower ? "Hand lowered" : "✋ Hand raised — click Lower hand anytime",
                    );
                  } else {
                    showToast(`${r.emoji} ${r.label}`);
                  }
                  setReactOpen(false);
                }}
                className={`rounded-xl px-2.5 py-1.5 transition hover:scale-110 ${
                  r.emote === "raise_hand" && handRaised
                    ? "bg-amber-500/30 ring-1 ring-amber-400"
                    : "hover:bg-white/15"
                }`}
              >
                {r.emoji}
              </button>
            ))}
          </div>
        )}

        {/* Settings popover (UI Theme + Floor Theme + Shortcuts) */}
        {settingsOpen && (
          <div
            role="dialog"
            aria-label="Office settings"
            data-testid="settings-popover"
            className="pointer-events-auto fixed bottom-20 right-4 z-40 flex w-72 flex-col gap-3 rounded-2xl border border-white/15 bg-zinc-900/95 p-4 text-xs text-white shadow-2xl backdrop-blur-md"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold">Settings</span>
              <button
                type="button"
                aria-label="Close settings"
                onClick={() => setSettingsOpen(false)}
                className="rounded px-1.5 py-0.5 text-white/70 hover:bg-white/10"
              >
                ×
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] text-white/70">Interface theme</span>
              <ThemeToggle compact />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] text-white/70">Floor finish</span>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-white/10 p-1">
                {(["warm", "slate", "studio"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    data-testid={`theme-${t}`}
                    onClick={() => {
                      setFloorTheme(t);
                      bus.emit("setFloorTheme", t);
                    }}
                    className={`rounded-md py-1 capitalize ${
                      floorTheme === t ? "bg-accent text-white" : "text-white/75 hover:bg-white/15"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1.5 border-t border-white/10 pt-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-white/70">Hearing spotlight</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={spotlightEnabled}
                  data-testid="spotlight-toggle"
                  onClick={() => setSpotlightEnabled((v) => !v)}
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                    spotlightEnabled ? "bg-accent text-white" : "bg-white/15 text-white/70"
                  }`}
                >
                  {spotlightEnabled ? "On" : "Off"}
                </button>
              </div>
              {spotlightEnabled && (
                <label className="flex items-center gap-2 text-[11px] text-white/75">
                  <span className="shrink-0">Dim</span>
                  <input
                    type="range"
                    min={0.15}
                    max={0.7}
                    step={0.05}
                    value={spotlightStrength}
                    aria-label="Spotlight strength"
                    data-testid="spotlight-strength"
                    onChange={(e) => setSpotlightStrength(Number(e.target.value))}
                    className="h-1.5 w-full accent-accent"
                  />
                  <span className="w-7 text-right tabular-nums">
                    {Math.round(spotlightStrength * 100)}%
                  </span>
                </label>
              )}
              <span className="text-[10px] text-white/50">
                Visual cue only — never replaces room privacy.
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-white/10 pt-2.5">
              <span className="text-[11px] text-white/70">Office sounds &amp; music</span>
              <button
                type="button"
                role="switch"
                aria-checked={!sfxMuted}
                data-testid="sfx-toggle"
                onClick={() => setSfxMuted((v) => !v)}
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                  !sfxMuted ? "bg-accent text-white" : "bg-white/15 text-white/70"
                }`}
              >
                {sfxMuted ? "Muted" : "On"}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setShortcutsOpen(true);
              }}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-left text-white/85 hover:bg-white/10"
            >
              Keyboard &amp; mouse shortcuts (?)
            </button>
          </div>
        )}

        {activeTv && (
          <div
            role="dialog"
            aria-label={activeTv.label}
            data-testid="tv-modal"
            className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveTv(null);
            }}
          >
            <div className="flex w-full max-w-lg flex-col gap-3 rounded-2xl border border-white/15 bg-zinc-900/95 p-5 text-white shadow-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">{activeTv.label}</h2>
                  <p className="text-[11px] text-white/60">
                    Shows the current screen share in this area
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close TV"
                  onClick={() => setActiveTv(null)}
                  className="rounded-lg px-2 py-1 text-xs text-white/70 hover:bg-white/10"
                >
                  Close
                </button>
              </div>
              {media.activeShare ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-4 text-xs text-emerald-100">
                  Now showing <strong>{media.activeShare.name}</strong>&apos;s screen share in the
                  main viewer.
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-white/10 bg-zinc-950/70 p-6 text-center text-xs text-white/70">
                  <span className="text-2xl" aria-hidden>
                    📺
                  </span>
                  <span>No one is sharing their screen right now.</span>
                  <span className="text-[11px] text-white/45">
                    Click Share in the bottom bar to cast to the Lounge TV.
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {activeArcade && (
          <div
            role="dialog"
            aria-label={activeArcade.label}
            data-testid="arcade-modal"
            className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveArcade(null);
            }}
          >
            <div className="flex w-full max-w-xs flex-col gap-3 rounded-2xl border border-white/15 bg-zinc-900/95 p-5 text-white shadow-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">{activeArcade.label} · Tic-Tac-Toe</h2>
                  <p className="text-[11px] text-white/60">
                    {arcadeBoard.winner
                      ? arcadeBoard.winner === "Draw"
                        ? "It's a draw!"
                        : `${arcadeBoard.winner} wins!`
                      : `Next turn: ${arcadeBoard.turn}`}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close arcade"
                  onClick={() => setActiveArcade(null)}
                  className="rounded-lg px-2 py-1 text-xs text-white/70 hover:bg-white/10"
                >
                  Close
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {arcadeBoard.cells.map((cell, idx) => (
                  <button
                    key={idx}
                    type="button"
                    data-testid={`arcade-cell-${idx}`}
                    disabled={Boolean(cell) || Boolean(arcadeBoard.winner)}
                    onClick={() => playArcadeCell(idx)}
                    className="flex h-16 items-center justify-center rounded-xl border border-white/15 bg-zinc-950/80 text-xl font-bold text-white hover:bg-white/10 disabled:cursor-default"
                  >
                    <span className={cell === "X" ? "text-sky-400" : "text-amber-400"}>{cell}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="arcade-reset"
                onClick={resetArcade}
                className="rounded-xl bg-white/10 py-1.5 text-xs font-medium text-white hover:bg-white/20"
              >
                New game
              </button>
            </div>
          </div>
        )}

        {activeWhiteboard && (
          <div
            role="dialog"
            aria-label={activeWhiteboard.label}
            data-testid="whiteboard-modal"
            className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveWhiteboard(null);
            }}
          >
            <div className="flex w-full max-w-lg flex-col gap-3 rounded-2xl border border-white/15 bg-zinc-900/95 p-5 text-white shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">{activeWhiteboard.label}</h2>
                  <p className="text-[11px] text-white/60">
                    Shared live notes · saved per board for everyone in this office
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close whiteboard"
                  onClick={() => setActiveWhiteboard(null)}
                  className="rounded-lg px-2 py-1 text-xs text-white/70 hover:bg-white/10"
                >
                  Close
                </button>
              </div>
              <textarea
                data-testid="whiteboard-textarea"
                rows={10}
                maxLength={2000}
                value={whiteboardText}
                onChange={(e) => {
                  const val = e.target.value;
                  setWhiteboardText(val);
                  room.send(MSG.objectInteract, {
                    objectId: activeWhiteboard.objectId,
                    action: "update_note",
                    payload: val,
                  });
                }}
                placeholder="Write notes, action items, or meeting links…"
                className="w-full resize-none rounded-xl border border-white/15 bg-zinc-950/80 p-3 font-mono text-xs text-white placeholder:text-white/35 focus:border-accent focus:outline-none"
              />
              <div className="flex items-center justify-between text-[11px] text-white/50">
                <span>{whiteboardText.length} / 2000 characters</span>
                <span>Synced live</span>
              </div>
            </div>
          </div>
        )}

        {contextMenu && (
          <MapContextMenu
            screenX={contextMenu.screenX}
            screenY={contextMenu.screenY}
            title={getContextMenuSpec(contextMenu).title}
            subtitle={getContextMenuSpec(contextMenu).subtitle}
            items={getContextMenuSpec(contextMenu).items.map((item) => ({
              ...item,
              onSelect: () => handleContextMenuAction(contextMenu, item.id),
            }))}
            onClose={() => setContextMenu(null)}
          />
        )}

        {/* 3-zone Bottom control bar: Left (Status + Profile) · Centre (Mic, Cam, Share, React) · Right (People, Chat, Map, Settings, Manage, Leave) */}
        <div
          data-testid="bottom-bar"
          className="pointer-events-auto fixed bottom-3 left-1/2 z-30 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-2xl border border-white/15 bg-zinc-900/92 px-2.5 py-1.5 text-xs text-white shadow-2xl backdrop-blur-md"
        >
          {/* Left zone: Status & Profile */}
          <div className="flex items-center gap-1.5 border-r border-white/10 pr-2">
            <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-800 px-2 py-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  status === "free"
                    ? "bg-emerald-400"
                    : status === "busy"
                      ? "bg-red-500"
                      : "bg-amber-400"
                }`}
                aria-hidden
              />
              <select
                aria-label="Your status"
                data-testid="status-select"
                value={status}
                onChange={(e) => changeStatus(e.target.value as Status)}
                className="bg-zinc-800 text-xs font-medium text-white focus:outline-none"
              >
                <option value="free">Free</option>
                <option value="busy">Busy</option>
                <option value="away">Away</option>
              </select>
            </div>

            <button
              type="button"
              data-testid="profile-toggle"
              title="Edit name, avatar & team"
              onClick={() => setProfileOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-white/10 px-2.5 py-1.5 font-medium text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4 fill-current" aria-hidden>
                <path d="M10 3a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm-6 13.2c0-2.6 2.7-4.2 6-4.2s6 1.6 6 4.2V17H4v-.8Z" />
              </svg>
              <span className="hidden xl:inline">Profile</span>
            </button>
          </div>

          {/* Centre zone: Mic (+picker), Cam (+picker), Share, React */}
          <div className="flex items-center gap-1.5 border-r border-white/10 pr-2">
            <div className="flex items-center overflow-hidden rounded-xl bg-white/10">
              <button
                type="button"
                title={mediaDisabledReason ?? "Toggle microphone (M)"}
                onClick={() => void mediaRef.current?.setMicEnabled(!media.micEnabled)}
                disabled={media.connection !== "connected" || !media.canPublish}
                aria-pressed={media.micEnabled}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 ${
                  media.micEnabled
                    ? "bg-emerald-600 text-white hover:bg-emerald-500"
                    : "hover:bg-white/15"
                }`}
              >
                <svg viewBox="0 0 20 20" className="h-4 w-4 fill-current" aria-hidden>
                  <path d="M10 2a3 3 0 0 0-3 3v5a3 3 0 1 0 6 0V5a3 3 0 0 0-3-3Zm-5 8a5 5 0 0 0 4.25 4.94V17H7v1.5h6V17h-2.25v-2.06A5 5 0 0 0 15 10h-1.5a3.5 3.5 0 1 1-7 0H5Z" />
                </svg>
                <span>{media.micEnabled ? "Mic" : "Mic OFF"}</span>
              </button>
              <button
                type="button"
                aria-label="Choose microphone"
                title="Choose microphone"
                onClick={() => {
                  const next = !micPickerOpen;
                  setMicPickerOpen(next);
                  setCamPickerOpen(false);
                  setReactOpen(false);
                  setSettingsOpen(false);
                  if (next) void refreshDevices();
                }}
                className="border-l border-white/10 px-1.5 py-1.5 text-[10px] text-white/75 hover:bg-white/15"
              >
                ▾
              </button>
            </div>

            <div className="flex items-center overflow-hidden rounded-xl bg-white/10">
              <button
                type="button"
                title={mediaDisabledReason ?? "Toggle camera (V)"}
                onClick={() => void mediaRef.current?.setCamEnabled(!media.camEnabled)}
                disabled={media.connection !== "connected" || !media.canPublish}
                aria-pressed={media.camEnabled}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 ${
                  media.camEnabled
                    ? "bg-emerald-600 text-white hover:bg-emerald-500"
                    : "hover:bg-white/15"
                }`}
              >
                <svg viewBox="0 0 20 20" className="h-4 w-4 fill-current" aria-hidden>
                  <path d="M3 5.5A1.5 1.5 0 0 1 4.5 4h7A1.5 1.5 0 0 1 13 5.5v9a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 14.5v-9Zm11.5 2.4 3.2-2.1A.75.75 0 0 1 19 6.4v7.2a.75.75 0 0 1-1.3.6l-3.2-2.1V7.9Z" />
                </svg>
                <span>{media.camEnabled ? "Cam" : "Cam OFF"}</span>
              </button>
              <button
                type="button"
                aria-label="Choose camera"
                title="Choose camera"
                onClick={() => {
                  const next = !camPickerOpen;
                  setCamPickerOpen(next);
                  setMicPickerOpen(false);
                  setReactOpen(false);
                  setSettingsOpen(false);
                  if (next) void refreshDevices();
                }}
                className="border-l border-white/10 px-1.5 py-1.5 text-[10px] text-white/75 hover:bg-white/15"
              >
                ▾
              </button>
            </div>

            <button
              type="button"
              data-testid="share-button"
              title={shareDisabledReason ?? "Share your screen"}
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
              className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 ${
                media.isSharing
                  ? "bg-accent text-white hover:opacity-90"
                  : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4 fill-current" aria-hidden>
                <path d="M2.5 4A1.5 1.5 0 0 1 4 2.5h12A1.5 1.5 0 0 1 17.5 4v8.5A1.5 1.5 0 0 1 16 14h-4.5v2h2.5v1.5h-8V16h2.5v-2H4a1.5 1.5 0 0 1-1.5-1.5V4Zm7.5 2.2-2.7 2.8h1.9v2.8h1.6V9h1.9L10 6.2Z" />
              </svg>
              <span>
                {media.isSharing
                  ? "Stop"
                  : media.activeShare
                    ? `${media.activeShare.name} sharing`
                    : "Share"}
              </span>
            </button>

            <button
              type="button"
              data-testid="react-toggle"
              title="Send a reaction"
              aria-expanded={reactOpen}
              onClick={() => {
                setReactOpen((o) => !o);
                setMicPickerOpen(false);
                setCamPickerOpen(false);
                setSettingsOpen(false);
              }}
              className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                reactOpen ? "bg-accent text-white" : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              <span aria-hidden>👋</span>
              <span className="hidden lg:inline">React</span>
            </button>
          </div>

          {/* Right zone: People, Chat, Map, Settings, Manage (owner), Leave */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="people-toggle"
              title="People list"
              onClick={() => {
                if (panelOpen && panelTab === "people") {
                  setPanelOpen(false);
                } else {
                  setManageOpen(false);
                  setPanelTab("people");
                  setPanelOpen(true);
                }
              }}
              aria-pressed={panelOpen && panelTab === "people"}
              className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                panelOpen && panelTab === "people"
                  ? "bg-accent text-white"
                  : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              <span>People</span>
              <span className="rounded bg-white/15 px-1 text-[10px]">{people.length}</span>
            </button>

            <button
              type="button"
              data-testid="chat-toggle"
              title="Chat (C)"
              onClick={() => {
                if (panelOpen && panelTab === "chat") {
                  setPanelOpen(false);
                } else {
                  setManageOpen(false);
                  setPanelTab("chat");
                  setPanelOpen(true);
                }
              }}
              aria-pressed={panelOpen && panelTab === "chat"}
              className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                panelOpen && panelTab === "chat"
                  ? "bg-accent text-white"
                  : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              <span>Chat</span>
            </button>

            <button
              type="button"
              data-testid="map-toggle"
              title="Toggle minimap (G)"
              aria-pressed={minimapOpen}
              onClick={() => setMinimapOpen((o) => !o)}
              className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                minimapOpen
                  ? "bg-white/20 text-white"
                  : "bg-white/10 text-white/75 hover:bg-white/15"
              }`}
            >
              <span>Map</span>
            </button>

            <button
              type="button"
              data-testid="settings-toggle"
              title="Theme, floor & shortcuts"
              aria-expanded={settingsOpen}
              onClick={() => {
                setSettingsOpen((o) => !o);
                setMicPickerOpen(false);
                setCamPickerOpen(false);
                setReactOpen(false);
              }}
              className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                settingsOpen ? "bg-accent text-white" : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              <span aria-hidden>⚙</span>
              <span className="hidden xl:inline">Settings</span>
            </button>

            {selfIsOwner && (
              <button
                type="button"
                data-testid="manage-toggle"
                aria-pressed={manageOpen}
                onClick={() => {
                  const next = !manageOpen;
                  setManageOpen(next);
                  if (next) setPanelOpen(false);
                }}
                className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  manageOpen ? "bg-accent text-white" : "bg-white/10 text-white hover:bg-white/20"
                }`}
              >
                <span>Manage</span>
              </button>
            )}

            <button
              type="button"
              data-testid="leave-button"
              onClick={() => setConfirmLeave(true)}
              className="flex items-center gap-1.5 rounded-xl bg-red-600/90 px-3 py-1.5 font-medium text-white hover:bg-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              <span>Leave</span>
            </button>
          </div>
        </div>

        {/* Leave confirmation dialog */}
        {confirmLeave && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm leaving office"
            data-testid="leave-confirm-dialog"
            className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
            onClick={() => setConfirmLeave(false)}
          >
            <div
              className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-white/15 bg-zinc-900 p-5 text-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-base font-semibold">Leave {officeName}?</h2>
              <p className="text-xs text-white/70">
                Your mic and camera will disconnect. You can rejoin anytime with one click.
              </p>
              <div className="flex justify-end gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setConfirmLeave(false)}
                  className="rounded-lg border border-white/25 px-3 py-1.5 hover:bg-white/10"
                >
                  Stay
                </button>
                <button
                  type="button"
                  data-testid="leave-confirm-button"
                  onClick={() => {
                    setConfirmLeave(false);
                    if (handRaised) room.send(MSG.emote, { emote: "" });
                    void room.leave(true);
                  }}
                  className="rounded-lg bg-red-600 px-3.5 py-1.5 font-medium text-white hover:bg-red-500"
                >
                  Leave office
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
