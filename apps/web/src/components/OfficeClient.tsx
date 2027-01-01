"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  floorDataFromTemplate,
  getCatalogItem,
  resolveOfficeSlots,
  slotAt,
  type ChatHistoryPayload,
  type ChatRecord,
  type Direction,
  type EditorLockPayload,
  type FloorData,
  type FloorPublishedPayload,
  type FloorTheme,
  type FloorVersion,
  type IdlePayload,
  type JoinOptions,
  type KnockIncomingPayload,
  type KnockResultPayload,
  type LayoutConfig,
  type MemberProfile,
  type ObjectDeniedPayload,
  type OfficeConfigPayload,
  type PlacedObject,
  type ProfileUpdatedPayload,
  type PublicTeamInfo,
  type RemovedPayload,
  type SeatDeniedPayload,
  type ServerErrorPayload,
  type Status,
  type TemplateId,
  type WaveReceivedPayload,
} from "@nearspace/shared";
import { AccountMenu } from "@/components/AccountMenu";
import { DeviceCheck } from "@/components/DeviceCheck";
import { FloorEditorPanel, type FloorEditorTool } from "@/components/FloorEditorPanel";
import { ManageOfficeModal } from "@/components/ManageOfficeModal";
import { Minimap } from "@/components/Minimap";
import { OfficeBottomBar } from "@/components/OfficeBottomBar";
import { OfficeRightRail } from "@/components/OfficeRightRail";
import {
  OfficeSidebar,
  threadStorageKey,
  type ActiveThread,
  type SidebarPerson,
} from "@/components/OfficeSidebar";
import { ProfileModal } from "@/components/ProfileModal";
import { ScreenShareView } from "@/components/ScreenShareView";
import { SmallScreenGuard } from "@/components/SmallScreenGuard";
import { SelfViewTile, VideoTiles } from "@/components/VideoTiles";
import { AlertTriangle, ArrowLeft, Clock, LogOut, ShieldAlert, Users } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Dialog,
  Input,
  Select,
  ThemeToggle,
  ToastStack,
  Toggle,
  type ToastItem,
  type ToastTone,
} from "@/components/ui";
import { recordRecentOffice } from "@/lib/recentOffices";
import { createBus, type GameBus, type HudInfo, type MapContextMenuPayload } from "@/game/events";
import { MapContextMenu, type ContextMenuItem } from "@/components/MapContextMenu";
import { getPublicEnv, realtimeHttpBaseUrl } from "@/lib/env";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { MediaController, type MediaSnapshot } from "@/media/MediaController";
import { DemoBotAudio, computeDemoBotVolume } from "@/media/demoBotAudio";
import type { InitialMediaPrefs } from "@/media/deviceCheck";
import type { LocalVideoTrack } from "livekit-client";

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
        <div className="flex min-h-screen flex-col bg-bg text-fg">
          <header className="relative z-30 border-b border-border bg-surface/80 backdrop-blur-md">
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
              <Link
                href="/"
                className="flex items-center gap-2 text-sm font-semibold tracking-tight text-fg"
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-accent text-xs font-bold text-accent-fg">
                  N
                </span>
                <span>Nearspace</span>
              </Link>
              <div className="flex items-center gap-3">
                <ThemeToggle compact />
                <AccountMenu />
              </div>
            </div>
          </header>
          <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-12">
            <Card className="flex flex-col gap-4 p-6">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger">
                  <AlertTriangle className="h-5 w-5" aria-hidden />
                </span>
                <div>
                  <h1 className="text-lg font-semibold text-fg">Can&apos;t open office</h1>
                  <p className="text-xs text-muted">
                    This invite link may have expired or been reset.
                  </p>
                </div>
              </div>
              <p
                role="alert"
                className="rounded-[var(--radius-md)] border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
              >
                {inviteError}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Link
                  href="/o/demo"
                  className="inline-flex items-center justify-center rounded-[var(--radius-md)] bg-accent px-4 py-2 text-xs font-medium text-accent-fg shadow-[var(--shadow-sm)] transition hover:bg-accent-hover"
                >
                  Try the demo
                </Link>
                <Link
                  href="/dashboard"
                  className="inline-flex items-center justify-center rounded-[var(--radius-md)] border border-border-strong bg-surface px-4 py-2 text-xs font-medium text-fg transition hover:bg-surface-2"
                >
                  My offices
                </Link>
                <Link
                  href="/"
                  className="inline-flex items-center justify-center rounded-[var(--radius-md)] px-3 py-2 text-xs font-medium text-muted transition hover:bg-surface-2 hover:text-fg"
                >
                  Back home
                </Link>
              </div>
            </Card>
          </main>
        </div>
      </>
    );
  }

  if (!resolved) {
    return (
      <>
        <SmallScreenGuard />
        <main
          role="status"
          className="flex min-h-screen flex-col items-center justify-center gap-3 bg-bg p-6 text-sm text-muted"
        >
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-border-strong border-t-accent" />
          <span>Loading office…</span>
        </main>
      </>
    );
  }

  if (phase.kind === "removed") {
    return (
      <>
        <SmallScreenGuard />
        <div className="flex min-h-screen flex-col items-center justify-center bg-bg p-6 text-fg">
          <Card className="flex w-full max-w-md flex-col gap-4 p-6">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger">
                <ShieldAlert className="h-5 w-5" aria-hidden />
              </span>
              <h1 className="text-lg font-semibold">Removed from {resolved.name}</h1>
            </div>
            <p
              role="alert"
              className="rounded-[var(--radius-md)] border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
            >
              {phase.reason}
            </p>
            <div className="flex gap-2">
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-[var(--radius-md)] bg-accent px-4 py-2 text-xs font-medium text-accent-fg transition hover:bg-accent-hover"
              >
                Back home
              </Link>
            </div>
          </Card>
        </div>
      </>
    );
  }

  if (phase.kind === "idle") {
    return (
      <>
        <SmallScreenGuard />
        <div
          data-testid="idle-screen"
          className="flex min-h-screen flex-col items-center justify-center bg-bg p-6 text-fg"
        >
          <Card className="flex w-full max-w-md flex-col gap-4 p-6">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning">
                <Clock className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <h1 className="text-lg font-semibold">Still there?</h1>
                <p role="status" className="text-xs text-muted">
                  {phase.reason}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant="primary"
                size="sm"
                data-testid="rejoin-button"
                onClick={() => void performJoin()}
              >
                Rejoin
              </Button>
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-[var(--radius-md)] border border-border-strong bg-surface px-4 py-2 text-xs font-medium text-fg transition hover:bg-surface-2"
              >
                Back home
              </Link>
            </div>
          </Card>
        </div>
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
        <div className="flex min-h-screen flex-col items-center justify-center bg-bg p-6 text-fg">
          <Card className="flex w-full max-w-md flex-col gap-4 p-6">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-fg-subtle">
                <LogOut className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <h1 className="text-lg font-semibold">You left {resolved.name}</h1>
                <p role="status" className="text-xs text-muted">
                  Your profile is saved if you want to jump back in.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="sm" onClick={() => void performJoin()}>
                Rejoin
              </Button>
              <Link
                href="/dashboard"
                className="inline-flex items-center justify-center rounded-[var(--radius-md)] border border-border-strong bg-surface px-4 py-2 text-xs font-medium text-fg transition hover:bg-surface-2"
              >
                My offices
              </Link>
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-[var(--radius-md)] px-3 py-2 text-xs font-medium text-muted transition hover:bg-surface-2 hover:text-fg"
              >
                Back home
              </Link>
            </div>
          </Card>
        </div>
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

function CameraBubble({
  track,
  x,
  y,
  zoom,
  name,
  status,
}: {
  track: LocalVideoTrack;
  x: number;
  y: number;
  zoom: number;
  name: string;
  status: Status;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  const size = Math.max(44, Math.min(76, Math.round(44 * zoom)));
  const ring =
    status === "busy" ? "ring-danger" : status === "away" ? "ring-warning" : "ring-success";

  return (
    <div
      data-testid="camera-bubble"
      style={{
        left: `${x}px`,
        top: `${y}px`,
        width: `${size}px`,
        height: `${size}px`,
      }}
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2"
    >
      <div
        className={`h-full w-full overflow-hidden rounded-full bg-surface shadow-[var(--shadow-md)] ring-2 ${ring}`}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="h-full w-full -scale-x-100 object-cover"
        />
      </div>
      <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-surface/90 px-2 py-0.5 text-[10px] font-semibold text-fg shadow">
        {name}
      </span>
    </div>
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
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<MediaController | null>(null);
  const botAudioRef = useRef<DemoBotAudio | null>(null);
  const botConnectedRef = useRef(false);
  const statusRef = useRef<Status>("free");
  const kickedRef = useRef(false);
  const [hud, setHud] = useState<HudInfo | null>(null);
  const [media, setMedia] = useState<MediaSnapshot>(EMPTY_MEDIA);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeThread, setActiveThread] = useState<ActiveThread | null>(null);
  const activeThreadRef = useRef<ActiveThread | null>(null);
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [popoutActive, setPopoutActive] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [manageSlotId, setManageSlotId] = useState<string | null>(null);
  const [floorEditorOpen, setFloorEditorOpen] = useState(false);
  const [editorDraft, setEditorDraft] = useState<FloorData | null>(null);
  const [editorHistory, setEditorHistory] = useState<FloorData[]>([]);
  const [editorHistoryIdx, setEditorHistoryIdx] = useState(-1);
  const [editorDirty, setEditorDirty] = useState(false);
  const [editorTool, setEditorTool] = useState<FloorEditorTool>("select");
  const [editorCatalogId, setEditorCatalogId] = useState<string | null>(null);
  const [editorRotation, setEditorRotation] = useState<Direction>("down");
  const [editorColor, setEditorColor] = useState<string>("rust");
  const [editorFloorBrushKey, setEditorFloorBrushKey] = useState<string>("FLOOR_WARM_A");
  const [editorWallBrushKind, setEditorWallBrushKind] = useState<"glass" | "solid">("glass");
  const [editorPrefabId, setEditorPrefabId] = useState<string | null>(null);
  const [editorSelectedIds, setEditorSelectedIds] = useState<string[]>([]);
  const [editorClipboard, setEditorClipboard] = useState<PlacedObject[]>([]);
  const [editorLock, setEditorLock] = useState<EditorLockPayload | null>(null);
  const [editorPublishing, setEditorPublishing] = useState(false);
  const [editorPublishError, setEditorPublishError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cameraBubbleEnabled, setCameraBubbleEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("nearspace:cameraBubble") === "1";
  });
  const [skipJoinPref, setSkipJoinPref] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("nearspace:skipJoin") === "1";
  });
  const [selfScreenPos, setSelfScreenPos] = useState<{
    x: number;
    y: number;
    zoom: number;
  } | null>(null);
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
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>(prefs.audioDeviceId ?? "");
  const [selectedCamId, setSelectedCamId] = useState<string>(prefs.videoDeviceId ?? "");
  const [selectedSpeakerId, setSelectedSpeakerId] = useState<string>(prefs.speakerDeviceId ?? "");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeqRef = useRef(1);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deviceToastShownRef = useRef(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [selfName, setSelfName] = useState(initialSelfName);
  const [selfAvatarId, setSelfAvatarId] = useState(initialSelfAvatarId);
  const [selfTeamId, setSelfTeamId] = useState<string | null>(initialSelfTeamId);
  const [templateId, setTemplateId] = useState<TemplateId>(initialTemplateId);
  const [teams, setTeams] = useState<PublicTeamInfo[]>(initialTeams);
  const [layoutConfig, setLayoutConfig] = useState<LayoutConfig>(initialLayoutConfig);
  const [status, setStatus] = useState<Status>("free");
  const [floorTheme, setFloorTheme] = useState<FloorTheme>(initialFloorTheme);
  const [messagesByKey, setMessagesByKey] = useState<Record<string, ChatRecord[]>>({});
  const [unreadByKey, setUnreadByKey] = useState<Record<string, number>>({});
  const [chatError, setChatError] = useState<string | null>(null);
  const [people, setPeople] = useState<SidebarPerson[]>([]);
  const [selfUserId, setSelfUserId] = useState<string>("");
  const selfUserIdRef = useRef<string>("");
  const currentAreaIdRef = useRef<string>("open");
  const [selfIsOwner, setSelfIsOwner] = useState(false);
  const [selfIsAdmin, setSelfIsAdmin] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [reconnectLeftS, setReconnectLeftS] = useState(RECONNECT_WINDOW_S);
  const [botState, setBotState] = useState<{ connected: boolean; volume: number; muted: boolean }>({
    connected: false,
    volume: 0,
    muted: false,
  });

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((title: string, description?: string, tone: ToastTone = "info") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const id = `t_${toastSeqRef.current++}`;
    // Replace rather than stack so notifications stay quiet and never pile up.
    setToasts([{ id, title, description, tone }]);
    const durationMs = description ? 3200 : 2100;
    toastTimerRef.current = setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Keep activeThreadRef synced for unread badge checks inside message listeners.
  useEffect(() => {
    activeThreadRef.current = sidebarOpen ? activeThread : null;
  }, [sidebarOpen, activeThread]);

  // Trigger a resize event when sidebar collapses/expands so Phaser fills the new width smoothly.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      window.dispatchEvent(new Event("resize"));
    });
    return () => cancelAnimationFrame(id);
  }, [sidebarOpen]);

  // Hide/show local pixel sprite when camera bubble is active and camera is live.
  const showCameraBubble = Boolean(
    cameraBubbleEnabled && media.camEnabled && media.localVideoTrack && selfScreenPos,
  );
  useEffect(() => {
    bus.emit("setHideSelfSprite", showCameraBubble);
  }, [bus, showCameraBubble]);

  // Confirm active camera & mic via toast once LiveKit connects.
  useEffect(() => {
    if (media.connection !== "connected" || deviceToastShownRef.current) return;
    deviceToastShownRef.current = true;
    void (async () => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
      try {
        const list = await navigator.mediaDevices.enumerateDevices();
        const mics = list.filter((d) => d.kind === "audioinput");
        const cams = list.filter((d) => d.kind === "videoinput");
        const spks = list.filter((d) => d.kind === "audiooutput");
        setAudioInputs(mics);
        setVideoInputs(cams);
        setAudioOutputs(spks);
        const micLabel =
          (selectedMicId && mics.find((d) => d.deviceId === selectedMicId)?.label) ||
          mics[0]?.label ||
          "Default microphone";
        const camLabel =
          (selectedCamId && cams.find((d) => d.deviceId === selectedCamId)?.label) ||
          cams[0]?.label ||
          "Default camera";
        const parts: string[] = [];
        parts.push(media.micEnabled ? `Mic: ${micLabel}` : "Mic: muted");
        parts.push(media.camEnabled ? `Cam: ${camLabel}` : "Cam: off");
        showToast("Audio & video ready", parts.join(" · "), "success");
      } catch {
        // ignore enumerate error
      }
    })();
  }, [
    media.connection,
    media.micEnabled,
    media.camEnabled,
    selectedMicId,
    selectedCamId,
    showToast,
  ]);

  // Keep live map click-to-select synced with Manage Office side panel.
  useEffect(() => {
    bus.emit("setManageMode", manageOpen);
  }, [bus, manageOpen]);

  const pushDraftMutation = useCallback(
    (next: FloorData) => {
      setEditorDraft(next);
      setEditorDirty(true);
      setEditorPublishError(null);
      setEditorHistory((prev) => {
        const sliced = prev.slice(0, editorHistoryIdx + 1);
        const merged = [...sliced, next].slice(-50);
        setEditorHistoryIdx(merged.length - 1);
        return merged;
      });
    },
    [editorHistoryIdx],
  );

  const openFloorEditor = useCallback(() => {
    const initial = layoutConfig.floorData
      ? structuredClone(layoutConfig.floorData)
      : floorDataFromTemplate(templateId);
    setManageOpen(false);
    setEditorDraft(initial);
    setEditorHistory([initial]);
    setEditorHistoryIdx(0);
    setEditorDirty(false);
    setEditorSelectedIds([]);
    setEditorTool("select");
    setEditorCatalogId(null);
    setEditorPublishError(null);
    setFloorEditorOpen(true);
    room.send(MSG.editorLockAcquire, {});
  }, [layoutConfig.floorData, templateId, room]);

  const closeFloorEditor = useCallback(() => {
    setFloorEditorOpen(false);
    room.send(MSG.editorLockRelease, {});
  }, [room]);

  const undoEditor = useCallback(() => {
    if (editorHistoryIdx <= 0) return;
    const nextIdx = editorHistoryIdx - 1;
    const snap = editorHistory[nextIdx];
    if (!snap) return;
    setEditorHistoryIdx(nextIdx);
    setEditorDraft(snap);
    setEditorSelectedIds([]);
    setEditorDirty(true);
  }, [editorHistory, editorHistoryIdx]);

  const redoEditor = useCallback(() => {
    if (editorHistoryIdx < 0 || editorHistoryIdx >= editorHistory.length - 1) return;
    const nextIdx = editorHistoryIdx + 1;
    const snap = editorHistory[nextIdx];
    if (!snap) return;
    setEditorHistoryIdx(nextIdx);
    setEditorDraft(snap);
    setEditorSelectedIds([]);
    setEditorDirty(true);
  }, [editorHistory, editorHistoryIdx]);

  const rotateSelectedOrTool = useCallback(() => {
    if (editorTool === "place" && editorCatalogId) {
      const item = getCatalogItem(editorCatalogId);
      if (item && item.rotations.length > 1) {
        const idx = item.rotations.indexOf(editorRotation);
        setEditorRotation(item.rotations[(idx + 1) % item.rotations.length] ?? item.rotations[0]!);
      }
      return;
    }
    if (!editorDraft || editorSelectedIds.length !== 1) return;
    const id = editorSelectedIds[0]!;
    const target = editorDraft.placedObjects.find((o) => o.id === id);
    if (!target) return;
    const item = getCatalogItem(target.catalogId);
    if (!item || item.rotations.length <= 1) return;
    const idx = item.rotations.indexOf(target.rotation);
    const nextRot = item.rotations[(idx + 1) % item.rotations.length] ?? item.rotations[0]!;
    pushDraftMutation({
      ...editorDraft,
      placedObjects: editorDraft.placedObjects.map((o) =>
        o.id === id ? { ...o, rotation: nextRot } : o,
      ),
    });
  }, [
    editorTool,
    editorCatalogId,
    editorRotation,
    editorDraft,
    editorSelectedIds,
    pushDraftMutation,
  ]);

  const copySelected = useCallback(() => {
    if (!editorDraft || editorSelectedIds.length === 0) return;
    const sel = editorDraft.placedObjects.filter((o) => editorSelectedIds.includes(o.id));
    if (sel.length === 0) return;
    setEditorClipboard(sel.map((o) => ({ ...o })));
    showToast(`Copied ${sel.length} ${sel.length === 1 ? "item" : "items"}`);
  }, [editorDraft, editorSelectedIds, showToast]);

  const pasteObjects = useCallback(
    (source: PlacedObject[]) => {
      if (!editorDraft || source.length === 0) return;
      const clones: PlacedObject[] = source.map((o, idx) => ({
        ...o,
        id: `ed_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        tx: o.tx + 1,
        ty: o.ty + 1,
      }));
      pushDraftMutation({
        ...editorDraft,
        placedObjects: [...editorDraft.placedObjects, ...clones],
      });
      setEditorSelectedIds(clones.map((c) => c.id));
      setEditorTool("select");
      setEditorCatalogId(null);
    },
    [editorDraft, pushDraftMutation],
  );

  const duplicateSelected = useCallback(() => {
    if (!editorDraft || editorSelectedIds.length === 0) return;
    const sel = editorDraft.placedObjects.filter((o) => editorSelectedIds.includes(o.id));
    pasteObjects(sel);
  }, [editorDraft, editorSelectedIds, pasteObjects]);

  const deleteSelected = useCallback(() => {
    if (!editorDraft || editorSelectedIds.length === 0) return;
    const delSet = new Set(editorSelectedIds);
    pushDraftMutation({
      ...editorDraft,
      placedObjects: editorDraft.placedObjects.filter((o) => !delSet.has(o.id)),
    });
    setEditorSelectedIds([]);
  }, [editorDraft, editorSelectedIds, pushDraftMutation]);

  // Sync Floor Editor draft & tool state to Phaser.
  useEffect(() => {
    bus.emit("setFloorEditor", {
      active: floorEditorOpen,
      draft: editorDraft,
      tool: editorTool,
      catalogId: editorCatalogId,
      rotation: editorRotation,
      color: editorColor,
      floorBrushKey: editorFloorBrushKey,
      wallBrushKind: editorWallBrushKind,
      prefabId: editorPrefabId,
      selectedIds: editorSelectedIds,
    });
  }, [
    bus,
    floorEditorOpen,
    editorDraft,
    editorTool,
    editorCatalogId,
    editorRotation,
    editorColor,
    editorFloorBrushKey,
    editorWallBrushKind,
    editorPrefabId,
    editorSelectedIds,
  ]);

  // Receive draft placement / drag-move / selection updates from Phaser & lock state from server.
  useEffect(() => {
    const offDraft = bus.on("floorEditorDraftChange", ({ draft, selectedIds, mutated }) => {
      setEditorSelectedIds(selectedIds);
      if (mutated) {
        pushDraftMutation(draft);
      } else {
        setEditorDraft(draft);
      }
    });
    const offPub = room.onMessage(MSG.floorPublished, (res: FloorPublishedPayload) => {
      setEditorPublishing(false);
      if (res.ok) {
        setEditorDirty(false);
        setEditorPublishError(null);
        showToast("Floor published live", undefined, "success");
      } else {
        setEditorPublishError(res.error ?? "Could not publish floor.");
      }
    });
    const offLock = room.onMessage(MSG.editorLockState, (payload: EditorLockPayload) => {
      setEditorLock(payload.holderSessionId ? payload : null);
    });
    return () => {
      offDraft();
      offPub();
      offLock();
    };
  }, [bus, room, showToast, pushDraftMutation]);

  useEffect(() => {
    const offSlot = bus.on("slotClicked", ({ slotId }) => {
      setManageSlotId(slotId);
      setManageOpen(true);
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
      currentAreaIdRef.current = next.areaId;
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
    const offSelfScreen = bus.on("selfScreenPos", (pos) => {
      setSelfScreenPos(pos);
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
      setMessagesByKey((prev) => ({ ...prev, [payload.areaId]: payload.messages }));
    });
    const offChatNew = room.onMessage(MSG.chatNew, (msg: ChatRecord) => {
      setChatError(null);
      setMessagesByKey((prev) => {
        const list = prev[msg.areaId] ?? [];
        if (list.some((m) => m.id === msg.id)) return prev;
        return { ...prev, [msg.areaId]: [...list.slice(-199), msg] };
      });
      const openThread = activeThreadRef.current;
      const openKey = openThread
        ? threadStorageKey(openThread, currentAreaIdRef.current, selfUserIdRef.current)
        : null;
      if (msg.areaId !== openKey && msg.userId !== selfUserIdRef.current) {
        setUnreadByKey((prev) => ({ ...prev, [msg.areaId]: (prev[msg.areaId] ?? 0) + 1 }));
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
      const list: SidebarPerson[] = [];
      for (const [id, p] of room.state.players.entries()) {
        list.push({
          sessionId: id,
          userId: p.userId || id,
          name: p.name,
          avatarId: p.avatarId,
          status: p.status,
          areaId: p.areaId,
          teamId: p.teamId,
          x: p.x,
          y: p.y,
          isOwner: p.isOwner,
          isAdmin: p.isAdmin,
          isSpeaker: p.isSpeaker,
          isSelf: id === room.sessionId,
        });
        if (id === room.sessionId) {
          setSelfIsOwner(p.isOwner);
          setSelfIsAdmin(Boolean(p.isAdmin));
          const uid = p.userId || id;
          selfUserIdRef.current = uid;
          setSelfUserId(uid);
        }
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
      offSelfScreen();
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
    if (inviteCode) recordRecentOffice(inviteCode, officeName);
    return () => {
      document.title = prevTitle;
    };
  }, [officeName, inviteCode]);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setAudioInputs(list.filter((d) => d.kind === "audioinput"));
      setVideoInputs(list.filter((d) => d.kind === "videoinput"));
      setAudioOutputs(list.filter((d) => d.kind === "audiooutput"));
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
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && floorEditorOpen) {
        if (key === "z" && !e.shiftKey) {
          e.preventDefault();
          undoEditor();
          return;
        }
        if (key === "y" || (key === "z" && e.shiftKey)) {
          e.preventDefault();
          redoEditor();
          return;
        }
        if (key === "c") {
          e.preventDefault();
          copySelected();
          return;
        }
        if (key === "v") {
          e.preventDefault();
          pasteObjects(editorClipboard);
          return;
        }
        if (key === "d") {
          e.preventDefault();
          duplicateSelected();
          return;
        }
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (key === "m") {
        if (media.connection === "connected" && media.canPublish) {
          void mediaRef.current?.setMicEnabled(!media.micEnabled);
        }
      } else if (key === "v") {
        if (media.connection === "connected" && media.canPublish) {
          void mediaRef.current?.setCamEnabled(!media.camEnabled);
        }
      } else if (key === "c") {
        setSidebarOpen((o) => !o);
      } else if (key === "g") {
        setMinimapOpen((o) => !o);
      } else if (key === "r" && floorEditorOpen) {
        e.preventDefault();
        rotateSelectedOrTool();
      } else if (key === "e" && (selfIsOwner || selfIsAdmin) && !hud?.seatId) {
        if (floorEditorOpen) {
          closeFloorEditor();
        } else {
          openFloorEditor();
        }
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        floorEditorOpen &&
        editorSelectedIds.length > 0
      ) {
        e.preventDefault();
        deleteSelected();
      } else if (e.key === "?") {
        setShortcutsOpen((o) => !o);
      } else if (e.key === "Escape") {
        if (floorEditorOpen && editorTool !== "select") {
          setEditorTool("select");
          setEditorCatalogId(null);
          setEditorPrefabId(null);
          return;
        }
        setSettingsOpen(false);
        setSelectedPerson(null);
        setShortcutsOpen(false);
        setProfileOpen(false);
        setManageOpen(false);
        if (floorEditorOpen) closeFloorEditor();
        setConfirmLeave(false);
        setRestrictedPrompt(null);
        setGalleryOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    media.connection,
    media.canPublish,
    media.micEnabled,
    media.camEnabled,
    selfIsOwner,
    selfIsAdmin,
    hud?.seatId,
    floorEditorOpen,
    editorTool,
    editorSelectedIds.length,
    editorClipboard,
    openFloorEditor,
    closeFloorEditor,
    undoEditor,
    redoEditor,
    copySelected,
    pasteObjects,
    duplicateSelected,
    deleteSelected,
    rotateSelectedOrTool,
  ]);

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
      return;
    }
    const slots = resolveOfficeSlots(templateId, layoutConfig, teams);
    const teamSlot = selfTeamId ? slots.find((s) => s.teamId === selfTeamId) : null;
    if (teamSlot) {
      bus.emit("walkTo", { x: teamSlot.spawnX, y: teamSlot.spawnY });
      return;
    }
    const rec = slots.find((s) => s.spaceType === "reception");
    if (layoutConfig.entryPoint) {
      bus.emit("walkTo", layoutConfig.entryPoint);
    } else if (rec) {
      bus.emit("walkTo", { x: rec.spawnX, y: rec.spawnY });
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
        const targetPerson = people.find((p) => p.sessionId === target.sessionId);
        if (targetPerson) {
          selectThread({
            kind: "dm",
            targetUserId: targetPerson.userId,
            targetName: targetPerson.name,
          });
        } else {
          setSidebarOpen(true);
        }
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

  function selectThread(next: ActiveThread | null) {
    setActiveThread(next);
    setChatError(null);
    if (!next) return;
    setSidebarOpen(true);
    const key = threadStorageKey(next, hud?.areaId ?? "open", selfUserId);
    setUnreadByKey((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
    if (next.kind === "nearby") {
      room.send(MSG.chatLoad, { scope: "area" });
    } else if (next.kind === "channel") {
      room.send(MSG.chatLoad, { scope: "channel", channelId: next.channelId });
    } else {
      room.send(MSG.chatLoad, { scope: "dm", targetUserId: next.targetUserId });
    }
  }

  function sendThreadMessage(thread: ActiveThread, body: string) {
    if (thread.kind === "nearby") {
      room.send(MSG.chat, { scope: "area", body });
    } else if (thread.kind === "channel") {
      room.send(MSG.chat, { scope: "channel", channelId: thread.channelId, body });
    } else {
      room.send(MSG.chat, { scope: "dm", targetUserId: thread.targetUserId, body });
    }
  }

  function copyInviteLink() {
    const url =
      typeof window !== "undefined" && inviteCode
        ? `${window.location.origin}/o/${inviteCode}`
        : typeof window !== "undefined"
          ? window.location.href
          : "";
    if (!url) return;
    void navigator.clipboard?.writeText(url).then(
      () => showToast("Invite link copied", url, "success"),
      () => showToast("Copy invite link", url, "info"),
    );
  }

  function togglePopout() {
    if (typeof document === "undefined") return;
    const videoEl = document.querySelector<HTMLVideoElement>(
      '[data-testid="self-view-tile"] video, [data-testid="video-tiles"] video',
    );
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().finally(() => setPopoutActive(false));
      return;
    }
    if (videoEl && "requestPictureInPicture" in videoEl) {
      void videoEl
        .requestPictureInPicture()
        .then(() => {
          setPopoutActive(true);
          showToast("Popped out video", "Use the PiP window while browsing other tabs.");
        })
        .catch(() => {
          setPopoutActive((p) => !p);
          showToast(
            "Pop-out unavailable",
            "Turn on your camera or connect with someone first.",
            "warning",
          );
        });
    } else {
      setPopoutActive((p) => !p);
      showToast("Turn on camera to pop out video", undefined, "info");
    }
  }

  function removePerson(sessionId: string) {
    room.send(MSG.ownerRemove, { sessionId });
    showToast(
      "Person removed",
      "Reset the invite link in Dashboard to block anonymous guests from returning.",
      "warning",
    );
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

  const canManage = selfIsOwner || selfIsAdmin;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-bg text-fg">
      {/* Collapsible Discord-like left sidebar (docked beside the map, never floating over it) */}
      <OfficeSidebar
        open={sidebarOpen}
        onToggleOpen={() => setSidebarOpen((o) => !o)}
        officeName={officeName}
        isDemo={isDemo}
        zoneName={hud ? hud.zone : "Loading…"}
        areaId={hud?.areaId ?? "open"}
        selfUserId={selfUserId}
        selfName={selfName}
        selfAvatarId={selfAvatarId}
        selfStatus={status}
        selfIsOwner={selfIsOwner}
        selfIsAdmin={selfIsAdmin}
        people={people}
        teams={teams}
        areaLabelMap={areaLabelMap}
        activeThread={activeThread}
        onSelectThread={selectThread}
        messagesByKey={messagesByKey}
        unreadByKey={unreadByKey}
        chatError={chatError}
        onSendMessage={sendThreadMessage}
        onChangeStatus={changeStatus}
        onCopyInvite={copyInviteLink}
        onOpenProfile={() => setProfileOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenManage={
          canManage
            ? () => {
                if (floorEditorOpen) closeFloorEditor();
                else openFloorEditor();
              }
            : undefined
        }
        onOpenDashboard={() => router.push("/dashboard")}
        onRequestLeave={() => setConfirmLeave(true)}
        onWalkToPerson={(p) => {
          bus.emit("walkTo", { x: p.x, y: p.y });
          showToast(`Walking to ${p.name}`);
        }}
        onRemovePerson={removePerson}
        onAssignTeam={(sessionId, nextTeamId) =>
          room.send(MSG.ownerAssignTeam, { sessionId, teamId: nextTeamId })
        }
        onSetSpeaker={(sessionId, isSpeaker) =>
          room.send(MSG.ownerSpeakerSet, { sessionId, isSpeaker })
        }
      />

      {/* Main map stage — clear of floating panels except toasts and video tiles */}
      <div className="relative h-full min-w-0 flex-1 overflow-hidden bg-surface-subtle">
        <div
          ref={host}
          className="absolute inset-0"
          data-testid="game"
          onPointerDown={() => {
            if (document.activeElement instanceof HTMLElement) {
              document.activeElement.blur();
            }
          }}
        />

        {/* Optional circular camera bubble over the local avatar on the floor */}
        {showCameraBubble && media.localVideoTrack && selfScreenPos && (
          <CameraBubble
            track={media.localVideoTrack}
            x={selfScreenPos.x}
            y={selfScreenPos.y}
            zoom={selfScreenPos.zoom}
            name={selfName}
            status={status}
          />
        )}

        {/* Lightweight top-right media/audience readout & test telemetry anchor */}
        <div
          data-testid="hud"
          data-x={hud?.x ?? ""}
          data-y={hud?.y ?? ""}
          data-area={hud?.areaId ?? ""}
          data-seat={hud?.seatId ?? ""}
          data-people={hud?.people ?? ""}
          data-others={JSON.stringify(hud?.others ?? [])}
          className="pointer-events-none absolute right-3 top-3 z-20 flex items-center gap-2"
        >
          <div
            data-testid="audience"
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-border-strong bg-surface/90 px-3 py-1.5 text-[11px] font-medium text-fg shadow-[var(--shadow-sm)] backdrop-blur-md"
          >
            <span
              data-testid="media-status"
              title={`Media: ${media.connection}`}
              className={`h-2 w-2 shrink-0 rounded-full ${
                media.connection === "connected"
                  ? "bg-success"
                  : media.connection === "quiet"
                    ? "bg-accent"
                    : media.connection === "connecting"
                      ? "bg-warning"
                      : "bg-danger"
              }`}
            />
            <span className="max-w-52 truncate">{hearText}</span>
          </div>
        </div>

        {/* Floating remote video tiles — ONLY rendered when someone else or Demo Bot is connected */}
        <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2">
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

        {/* Movable self-view tile (hidden if camera bubble replaces it on the floor) */}
        {!showCameraBubble && (
          <SelfViewTile
            selfName={selfName}
            selfAvatarId={selfAvatarId}
            micEnabled={media.micEnabled}
            camEnabled={media.camEnabled}
            localVideoTrack={media.localVideoTrack}
            rightOffsetPx={manageOpen || floorEditorOpen ? 344 : minimapOpen ? 280 : 68}
          />
        )}

        {/* Compact bottom-centre whisper toast (never overlaps top-right status pill) */}
        <ToastStack toasts={toasts} onDismiss={dismissToast} position="bottom-center" />

        {/* Ephemeral top-centre status chips (reconnecting, demo tutorial, raised hand, knocks) */}
        <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex flex-col items-center gap-2 px-3">
          {reconnecting && (
            <div
              role="status"
              data-testid="reconnecting-banner"
              className="pointer-events-auto flex items-center gap-2 rounded-[var(--radius-md)] border border-warning/40 bg-surface/95 px-4 py-2 text-xs text-fg shadow-[var(--shadow-md)] backdrop-blur-md"
            >
              <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-warning/30 border-t-warning" />
              <span>
                Connection lost — reconnecting… ({reconnectLeftS}s left to restore your spot)
              </span>
            </div>
          )}

          {showDemoTutorial && (
            <div
              data-testid="demo-tip"
              className="pointer-events-auto flex items-center gap-3 rounded-[var(--radius-md)] border border-accent/35 bg-surface/95 px-3.5 py-2 text-xs text-fg shadow-[var(--shadow-md)] backdrop-blur-md"
            >
              <Badge tone="accent">Step {demoStep}/3</Badge>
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
                    Open the <strong>Map</strong> on the right rail or walk through a glass meeting
                    room door.
                  </>
                )}
              </span>
              <button
                type="button"
                aria-label="Dismiss demo tutorial"
                onClick={() => setDemoTutorialDismissed(true)}
                className="rounded px-1.5 py-0.5 text-muted hover:bg-surface-hover hover:text-fg"
              >
                ×
              </button>
            </div>
          )}

          {handRaised && (
            <div
              role="status"
              data-testid="lower-hand-chip"
              className="pointer-events-auto flex items-center gap-2 rounded-full border border-warning/40 bg-surface/95 px-3.5 py-1.5 text-xs text-fg shadow-[var(--shadow-md)] backdrop-blur-md"
            >
              <span>✋ Hand raised</span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  room.send(MSG.emote, { emote: "raise_hand" });
                  setHandRaised(false);
                  showToast("Hand lowered");
                }}
                className="h-6 rounded-full px-2.5 text-[11px]"
              >
                Lower hand
              </Button>
            </div>
          )}

          {following && (
            <div
              role="status"
              data-testid="following-chip"
              className="pointer-events-auto flex items-center gap-2 rounded-full border border-accent/40 bg-surface/95 px-3.5 py-1.5 text-xs text-fg shadow-[var(--shadow-md)] backdrop-blur-md"
            >
              <span>
                Following <strong>{following.name}</strong>
              </span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setFollowing(null);
                  bus.emit("followPerson", null);
                }}
                className="h-6 rounded-full px-2.5 text-[11px]"
              >
                Stop
              </Button>
            </div>
          )}

          {selectedPerson && (
            <div
              role="dialog"
              aria-label={`Actions for ${selectedPerson.name}`}
              data-testid="person-menu"
              className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-[var(--radius-lg)] border border-border-strong bg-surface/95 px-3.5 py-2 text-xs text-fg shadow-[var(--shadow-lg)] backdrop-blur-md"
            >
              <span className="font-semibold">{selectedPerson.name}</span>
              <Badge tone="neutral">{selectedPerson.status}</Badge>
              <div className="flex items-center gap-1.5">
                {selectedPersonBlockedSlot ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      room.send(MSG.knockRequest, { slotId: selectedPersonBlockedSlot.id });
                      setSelectedPerson(null);
                    }}
                  >
                    Knock
                  </Button>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        bus.emit("walkTo", { x: selectedPerson.x, y: selectedPerson.y });
                        showToast(`Walking to ${selectedPerson.name}`);
                        setSelectedPerson(null);
                      }}
                    >
                      Walk to
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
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
                    >
                      {following?.sessionId === selectedPerson.sessionId
                        ? "Stop following"
                        : "Follow"}
                    </Button>
                  </>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    room.send(MSG.emote, {
                      emote: "wave",
                      targetSessionId: selectedPerson.sessionId,
                    });
                    showToast(`Waved at ${selectedPerson.name} 👋`);
                    setSelectedPerson(null);
                  }}
                >
                  Wave
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const target = people.find((p) => p.sessionId === selectedPerson.sessionId);
                    if (target) {
                      selectThread({
                        kind: "dm",
                        targetUserId: target.userId,
                        targetName: target.name,
                      });
                    } else {
                      setSidebarOpen(true);
                    }
                    setSelectedPerson(null);
                  }}
                >
                  Message
                </Button>
                <button
                  type="button"
                  aria-label="Close person menu"
                  onClick={() => setSelectedPerson(null)}
                  className="rounded px-1.5 py-0.5 text-muted hover:bg-surface-hover hover:text-fg"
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
              className="pointer-events-auto flex items-center gap-3 rounded-[var(--radius-md)] border border-accent/40 bg-surface/95 px-4 py-2.5 text-xs text-fg shadow-[var(--shadow-lg)] backdrop-blur-md"
            >
              <span>
                <strong>{incomingKnock.fromName}</strong> is knocking on{" "}
                <strong>{incomingKnock.slotName}</strong>
              </span>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  room.send(MSG.knockRespond, { knockId: incomingKnock.knockId, admit: true });
                  setIncomingKnock(null);
                }}
              >
                Admit
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  room.send(MSG.knockRespond, { knockId: incomingKnock.knockId, admit: false });
                  setIncomingKnock(null);
                }}
              >
                Decline
              </Button>
            </div>
          )}

          {restrictedPrompt && (
            <div
              role="status"
              data-testid="knock-prompt"
              className="pointer-events-auto flex items-center gap-3 rounded-[var(--radius-md)] border border-border-strong bg-surface/95 px-4 py-2 text-xs text-fg shadow-[var(--shadow-lg)] backdrop-blur-md"
            >
              <span>
                <strong>{restrictedPrompt.slotName}</strong> is closed.
              </span>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  room.send(MSG.knockRequest, { slotId: restrictedPrompt.slotId });
                  setRestrictedPrompt(null);
                }}
              >
                Knock
              </Button>
              <button
                type="button"
                aria-label="Close knock prompt"
                onClick={() => setRestrictedPrompt(null)}
                className="rounded px-1.5 py-0.5 text-muted hover:bg-surface-hover"
              >
                ×
              </button>
            </div>
          )}

          {media.errorMessage && !reconnecting && (
            <div
              role="alert"
              data-testid="media-error"
              className="pointer-events-auto flex items-center gap-3 rounded-[var(--radius-md)] border border-warning/40 bg-surface/95 px-3 py-2 text-xs text-fg shadow-[var(--shadow-md)]"
            >
              <span>{media.errorMessage}</span>
              <Button size="sm" variant="secondary" onClick={() => mediaRef.current?.retry()}>
                Retry
              </Button>
            </div>
          )}

          {media.deviceNotice && (
            <div
              role="alert"
              className="pointer-events-auto flex max-w-lg items-center gap-2 rounded-[var(--radius-md)] border border-warning/40 bg-surface/95 px-3 py-2 text-xs text-fg shadow-[var(--shadow-md)]"
            >
              <span>{media.deviceNotice}</span>
              <button
                type="button"
                aria-label="Dismiss device notice"
                onClick={() => mediaRef.current?.dismissDeviceNotice()}
                className="rounded px-1.5 py-0.5 text-muted hover:bg-surface-hover"
              >
                ×
              </button>
            </div>
          )}

          {media.shareError && (
            <div
              role="alert"
              data-testid="share-error"
              className="pointer-events-auto flex max-w-lg items-center gap-2 rounded-[var(--radius-md)] border border-warning/40 bg-surface/95 px-3 py-2 text-xs text-fg shadow-[var(--shadow-md)]"
            >
              <span>{media.shareError}</span>
              <button
                type="button"
                aria-label="Dismiss screen share notice"
                onClick={() => mediaRef.current?.dismissShareError()}
                className="rounded px-1.5 py-0.5 text-muted hover:bg-surface-hover"
              >
                ×
              </button>
            </div>
          )}

          {media.audioPlaybackBlocked && media.connection === "connected" && (
            <Button
              size="sm"
              variant="primary"
              className="pointer-events-auto"
              onClick={() => void mediaRef.current?.startAudio()}
            >
              Enable audio playback
            </Button>
          )}
        </div>

        {/* Minimap popover anchored cleanly beside the right rail when toggled on */}
        {minimapOpen && (
          <div className="pointer-events-auto absolute bottom-20 right-16 z-20">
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
          </div>
        )}

        {/* Slim Right Rail: Edit floor (owner/admin), Map, Home, Find me, Zoom */}
        {!floorEditorOpen && (
          <OfficeRightRail
            canEditFloor={canManage}
            manageOpen={manageOpen || floorEditorOpen}
            onToggleManage={openFloorEditor}
            minimapOpen={minimapOpen}
            onToggleMinimap={() => setMinimapOpen((o) => !o)}
            onGoHome={goToHomeSpot}
            onFindMe={() => bus.emit("findMe", undefined)}
            zoom={hud?.zoom}
            onZoomIn={() => bus.emit("setZoom", 0.2)}
            onZoomOut={() => bus.emit("setZoom", -0.2)}
            onZoomFit={() => bus.emit("setZoom", "fit")}
          />
        )}

        <FloorEditorPanel
          open={floorEditorOpen}
          draft={editorDraft}
          dirty={editorDirty}
          publishing={editorPublishing}
          publishError={editorPublishError}
          editorLock={editorLock}
          selfSessionId={room.sessionId}
          versions={layoutConfig.floorVersions ?? []}
          tool={editorTool}
          catalogId={editorCatalogId}
          rotation={editorRotation}
          color={editorColor}
          floorBrushKey={editorFloorBrushKey}
          wallBrushKind={editorWallBrushKind}
          prefabId={editorPrefabId}
          selectedIds={editorSelectedIds}
          canUndo={editorHistoryIdx > 0}
          canRedo={editorHistoryIdx >= 0 && editorHistoryIdx < editorHistory.length - 1}
          hasClipboard={editorClipboard.length > 0}
          onClose={closeFloorEditor}
          onOpenAreasAndTeams={() => {
            closeFloorEditor();
            setManageOpen(true);
          }}
          onSelectTool={(nextTool, nextCatId, nextColor, nextRot, opts) => {
            setEditorTool(nextTool);
            if (nextCatId !== undefined) setEditorCatalogId(nextCatId);
            if (nextColor !== undefined) setEditorColor(nextColor);
            if (nextRot !== undefined) setEditorRotation(nextRot);
            if (opts?.floorBrushKey !== undefined) setEditorFloorBrushKey(opts.floorBrushKey);
            if (opts?.wallBrushKind !== undefined) setEditorWallBrushKind(opts.wallBrushKind);
            if (opts?.prefabId !== undefined) setEditorPrefabId(opts.prefabId);
          }}
          onUndo={undoEditor}
          onRedo={redoEditor}
          onRotateSelected={rotateSelectedOrTool}
          onChangeSelectedColor={(nextColor) => {
            if (!editorDraft || editorSelectedIds.length !== 1) return;
            const id = editorSelectedIds[0]!;
            pushDraftMutation({
              ...editorDraft,
              placedObjects: editorDraft.placedObjects.map((o) =>
                o.id === id ? { ...o, color: nextColor } : o,
              ),
            });
          }}
          onCopySelected={copySelected}
          onPasteClipboard={() => pasteObjects(editorClipboard)}
          onDuplicateSelected={duplicateSelected}
          onDeleteSelected={deleteSelected}
          onRestoreVersion={(v: FloorVersion) => {
            pushDraftMutation(structuredClone(v.floorData));
            setEditorSelectedIds([]);
            showToast("Restored version into draft", "Click Publish to apply live.");
          }}
          onResetToTemplate={() => {
            pushDraftMutation(floorDataFromTemplate(templateId));
            setEditorSelectedIds([]);
            showToast("Reset draft to template", "Click Publish to apply live.");
          }}
          onDiscard={() => {
            const fresh = layoutConfig.floorData
              ? structuredClone(layoutConfig.floorData)
              : floorDataFromTemplate(templateId);
            setEditorDraft(fresh);
            setEditorHistory([fresh]);
            setEditorHistoryIdx(0);
            setEditorSelectedIds([]);
            setEditorDirty(false);
            setEditorPublishError(null);
          }}
          onPublish={() => {
            if (!editorDraft) return;
            setEditorPublishing(true);
            setEditorPublishError(null);
            room.send(MSG.floorPublish, { floorData: editorDraft });
          }}
        />

        {/* Bottom centre bar (icon over label) + Leave standing apart */}
        <OfficeBottomBar
          status={status}
          onChangeStatus={changeStatus}
          micEnabled={media.micEnabled}
          camEnabled={media.camEnabled}
          canPublish={media.canPublish}
          mediaConnected={media.connection === "connected"}
          mediaDisabledReason={mediaDisabledReason ?? undefined}
          isSharing={media.isSharing}
          activeShareName={media.activeShare?.name ?? null}
          activeShareIsSelf={Boolean(media.activeShare?.isSelf)}
          shareDisabledReason={shareDisabledReason ?? undefined}
          audioInputs={audioInputs}
          videoInputs={videoInputs}
          audioOutputs={audioOutputs}
          selectedMicId={selectedMicId}
          selectedCamId={selectedCamId}
          selectedSpeakerId={selectedSpeakerId}
          onRefreshDevices={() => void refreshDevices()}
          onToggleMic={() => {
            void mediaRef.current?.setMicEnabled(!media.micEnabled);
          }}
          onToggleCam={() => {
            void mediaRef.current?.setCamEnabled(!media.camEnabled);
          }}
          onSelectMic={(id, label) => {
            setSelectedMicId(id);
            void mediaRef.current?.setAudioDevice(id);
            showToast("Microphone switched", label, "success");
          }}
          onSelectCam={(id, label) => {
            setSelectedCamId(id);
            void mediaRef.current?.setVideoDevice(id);
            showToast("Camera switched", label, "success");
          }}
          onSelectSpeaker={(id, label) => {
            setSelectedSpeakerId(id);
            void mediaRef.current?.setSpeakerDevice(id);
            showToast("Speakers switched", label, "success");
          }}
          onToggleShare={() => {
            if (media.isSharing) void mediaRef.current?.stopShare();
            else mediaRef.current?.requestShare();
          }}
          handRaised={handRaised}
          onSendEmote={(emote) => {
            const willLower = emote === "raise_hand" && handRaised;
            room.send(MSG.emote, { emote });
            if (emote === "raise_hand") {
              setHandRaised(!willLower);
            }
          }}
          galleryOpen={galleryOpen}
          onToggleGallery={() => setGalleryOpen((o) => !o)}
          popoutActive={popoutActive}
          onTogglePopout={togglePopout}
          onRequestLeave={() => setConfirmLeave(true)}
        />

        {media.activeShare && (
          <ScreenShareView
            share={media.activeShare}
            onStop={() => void mediaRef.current?.stopShare()}
          />
        )}

        {/* Gallery view dialog */}
        <Dialog
          open={galleryOpen}
          onClose={() => setGalleryOpen(false)}
          title="Video gallery"
          description={`Connected in ${hud?.zone ?? "this area"}`}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-[var(--radius-md)] border border-border bg-surface-subtle p-3">
              <div className="flex items-center gap-2.5">
                <AvatarPreview id={selfAvatarId} size={36} />
                <div>
                  <div className="text-xs font-semibold text-fg">{selfName} (you)</div>
                  <div className="text-[11px] text-muted">
                    {media.camEnabled ? "Camera on" : "Camera off"} ·{" "}
                    {media.micEnabled ? "Mic on" : "Muted"}
                  </div>
                </div>
              </div>
              <Badge tone={media.camEnabled ? "success" : "neutral"}>
                {media.camEnabled ? "LIVE" : "OFF"}
              </Badge>
            </div>
            {media.remoteTiles.length === 0 ? (
              <div className="flex items-center justify-center rounded-[var(--radius-md)] border border-dashed border-border-strong p-4 text-xs text-muted">
                Walk near colleagues or enter a meeting room to see them here.
              </div>
            ) : (
              media.remoteTiles.map((t) => (
                <div
                  key={t.sessionId}
                  className="flex items-center justify-between rounded-[var(--radius-md)] border border-border bg-surface-subtle p-3"
                >
                  <div className="flex items-center gap-2.5">
                    <AvatarPreview id={t.avatarId} size={36} />
                    <div>
                      <div className="text-xs font-semibold text-fg">{t.name}</div>
                      <div className="text-[11px] text-muted">
                        {t.micMuted ? "Muted" : `${Math.round(t.volume * 100)}% volume`}
                      </div>
                    </div>
                  </div>
                  <Badge tone={t.camMuted ? "neutral" : "success"}>
                    {t.camMuted ? "Audio" : "Video"}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </Dialog>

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

        {/* Settings dialog (opened from top-left Office menu) */}
        <Dialog
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          title="Settings"
          description="Appearance, audio, and avatar preferences"
        >
          <div data-testid="settings-popover" className="flex flex-col gap-4 text-xs">
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium text-fg">Interface theme</span>
              <ThemeToggle compact />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-medium text-fg">Floor finish</span>
              <div className="grid grid-cols-3 gap-1 rounded-[var(--radius-md)] border border-border bg-surface-subtle p-1">
                {(["warm", "slate", "studio"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    data-testid={`theme-${t}`}
                    onClick={() => {
                      setFloorTheme(t);
                      bus.emit("setFloorTheme", t);
                    }}
                    className={`rounded-[var(--radius-sm)] py-1.5 text-xs font-medium capitalize transition ${
                      floorTheme === t
                        ? "bg-accent text-white"
                        : "text-fg-subtle hover:bg-surface-hover"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <Toggle
                  checked={spotlightEnabled}
                  onChange={setSpotlightEnabled}
                  label="Hearing spotlight"
                  description="Visual cue only — never replaces room privacy"
                  data-testid="spotlight-toggle"
                />
              </div>
              {spotlightEnabled && (
                <label className="flex items-center gap-2 text-[11px] text-muted">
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
                  <span className="w-8 text-right tabular-nums">
                    {Math.round(spotlightStrength * 100)}%
                  </span>
                </label>
              )}
            </div>

            <div className="flex flex-col gap-3 border-t border-border pt-3">
              <Toggle
                checked={!sfxMuted}
                onChange={(v) => setSfxMuted(!v)}
                label="Office sounds & music"
                data-testid="sfx-toggle"
              />
              <Toggle
                checked={cameraBubbleEnabled}
                onChange={(next) => {
                  setCameraBubbleEnabled(next);
                  try {
                    window.localStorage.setItem("nearspace:cameraBubble", next ? "1" : "0");
                  } catch {
                    // ignore
                  }
                }}
                label="Camera bubble on map"
                description="Show live video circle instead of pixel avatar when camera is on"
                data-testid="camera-bubble-toggle"
              />
              <Toggle
                checked={skipJoinPref}
                onChange={(next) => {
                  setSkipJoinPref(next);
                  try {
                    window.localStorage.setItem("nearspace:skipJoin", next ? "1" : "0");
                  } catch {
                    // ignore
                  }
                }}
                label="Skip join screen next time"
                data-testid="settings-skip-join"
              />
            </div>

            <div className="border-t border-border pt-3">
              <Button
                variant="secondary"
                className="w-full justify-between"
                onClick={() => {
                  setSettingsOpen(false);
                  setShortcutsOpen(true);
                }}
              >
                <span>Keyboard &amp; mouse shortcuts</span>
                <kbd className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px]">?</kbd>
              </Button>
            </div>
          </div>
        </Dialog>

        {/* Keyboard shortcuts dialog */}
        <Dialog
          open={shortcutsOpen}
          onClose={() => setShortcutsOpen(false)}
          title="Keyboard & mouse shortcuts"
        >
          <ul className="flex flex-col gap-2 text-xs text-fg-subtle">
            <li className="flex justify-between">
              <span>Move avatar</span>
              <kbd className="rounded bg-surface-subtle px-1.5 py-0.5 text-fg">
                WASD / Arrows / Click
              </kbd>
            </li>
            <li className="flex justify-between">
              <span>Explore map</span>
              <kbd className="rounded bg-surface-subtle px-1.5 py-0.5 text-fg">
                Hold Left-Click + Drag
              </kbd>
            </li>
            <li className="flex justify-between">
              <span>Zoom in / out</span>
              <kbd className="rounded bg-surface-subtle px-1.5 py-0.5 text-fg">Scroll Wheel</kbd>
            </li>
            <li className="flex justify-between">
              <span>Toggle microphone</span>
              <kbd className="rounded bg-surface-subtle px-1.5 py-0.5 text-fg">M</kbd>
            </li>
            <li className="flex justify-between">
              <span>Toggle camera</span>
              <kbd className="rounded bg-surface-subtle px-1.5 py-0.5 text-fg">V</kbd>
            </li>
            <li className="flex justify-between">
              <span>Toggle sidebar</span>
              <kbd className="rounded bg-surface-subtle px-1.5 py-0.5 text-fg">C</kbd>
            </li>
            <li className="flex justify-between">
              <span>Toggle minimap</span>
              <kbd className="rounded bg-surface-subtle px-1.5 py-0.5 text-fg">G</kbd>
            </li>
          </ul>
        </Dialog>

        {/* TV modal */}
        <Dialog
          open={Boolean(activeTv)}
          onClose={() => setActiveTv(null)}
          title={activeTv?.label ?? "Lounge TV"}
          description="Shows the current screen share in this area"
        >
          {media.activeShare ? (
            <div className="rounded-[var(--radius-md)] border border-success/30 bg-success-soft p-4 text-xs text-fg">
              Now showing <strong>{media.activeShare.name}</strong>&apos;s screen share in the main
              viewer.
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 rounded-[var(--radius-md)] border border-border bg-surface-subtle p-6 text-center text-xs text-muted">
              <span>No one is sharing their screen right now.</span>
              <span>Click Share in the bottom bar to cast to the Lounge TV.</span>
            </div>
          )}
        </Dialog>

        {/* Arcade modal */}
        <Dialog
          open={Boolean(activeArcade)}
          onClose={() => setActiveArcade(null)}
          title={`${activeArcade?.label ?? "Arcade"} · Tic-Tac-Toe`}
          description={
            arcadeBoard.winner
              ? arcadeBoard.winner === "Draw"
                ? "It's a draw!"
                : `${arcadeBoard.winner} wins!`
              : `Next turn: ${arcadeBoard.turn}`
          }
        >
          <div data-testid="arcade-modal" className="flex flex-col gap-3">
            <div className="grid grid-cols-3 gap-2">
              {arcadeBoard.cells.map((cell, idx) => (
                <button
                  key={idx}
                  type="button"
                  data-testid={`arcade-cell-${idx}`}
                  disabled={Boolean(cell) || Boolean(arcadeBoard.winner)}
                  onClick={() => playArcadeCell(idx)}
                  className="flex h-16 items-center justify-center rounded-[var(--radius-md)] border border-border-strong bg-surface-subtle text-xl font-bold text-fg hover:bg-surface-hover disabled:cursor-default"
                >
                  <span className={cell === "X" ? "text-accent" : "text-warning"}>{cell}</span>
                </button>
              ))}
            </div>
            <Button variant="secondary" data-testid="arcade-reset" onClick={resetArcade}>
              New game
            </Button>
          </div>
        </Dialog>

        {/* Whiteboard modal */}
        <Dialog
          open={Boolean(activeWhiteboard)}
          onClose={() => setActiveWhiteboard(null)}
          title={activeWhiteboard?.label ?? "Whiteboard"}
          description="Shared live notes · saved per board for everyone in this office"
        >
          <div data-testid="whiteboard-modal" className="flex flex-col gap-2">
            <textarea
              data-testid="whiteboard-textarea"
              rows={10}
              maxLength={2000}
              value={whiteboardText}
              onChange={(e) => {
                if (!activeWhiteboard) return;
                const val = e.target.value;
                setWhiteboardText(val);
                room.send(MSG.objectInteract, {
                  objectId: activeWhiteboard.objectId,
                  action: "update_note",
                  payload: val,
                });
              }}
              placeholder="Write notes, action items, or meeting links…"
              className="w-full resize-none rounded-[var(--radius-md)] border border-border-strong bg-bg p-3 font-mono text-xs text-fg placeholder:text-muted focus:border-accent focus:outline-none"
            />
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>{whiteboardText.length} / 2000 characters</span>
              <span>Synced live</span>
            </div>
          </div>
        </Dialog>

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

        {/* Leave confirmation dialog */}
        <Dialog
          open={confirmLeave}
          onClose={() => setConfirmLeave(false)}
          title={`Leave ${officeName}?`}
          description="Your mic and camera will disconnect. You can rejoin anytime with one click."
        >
          <div data-testid="leave-confirm-dialog" className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmLeave(false)}>
              Stay
            </Button>
            <Button
              variant="danger"
              data-testid="leave-confirm-button"
              onClick={() => {
                setConfirmLeave(false);
                if (handRaised) room.send(MSG.emote, { emote: "" });
                void room.leave(true);
              }}
            >
              Leave office
            </Button>
          </div>
        </Dialog>
      </div>
    </div>
  );
}
