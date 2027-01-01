"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ANNOUNCEMENTS_CHANNEL_ID,
  ASSETS,
  AVATAR_COUNT,
  AVATAR_FRAMES,
  CHAT_MAX_LENGTH,
  GENERAL_CHANNEL_ID,
  dmAreaKey,
  teamChannelId,
  type ChatRecord,
  type PublicTeamInfo,
  type Status,
} from "@nearspace/shared";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Copy,
  Hash,
  Keyboard,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  PencilRuler,
  Search,
  Send,
  Settings,
  User,
  UserPlus,
  Users,
} from "lucide-react";
import type { PersonItem } from "./ChatPeoplePanel";
import { Badge, Button, Menu, type MenuItem } from "./ui";

export type ActiveThread =
  | { kind: "nearby" }
  | { kind: "channel"; channelId: string; label: string; readOnly?: boolean }
  | { kind: "dm"; targetUserId: string; targetName: string };

export interface SidebarPerson extends PersonItem {
  userId: string;
  isAdmin?: boolean;
}

interface OfficeSidebarProps {
  open: boolean;
  onToggleOpen: () => void;
  officeName: string;
  isDemo: boolean;
  zoneName: string;
  areaId: string;
  selfUserId: string;
  selfName: string;
  selfAvatarId: number;
  selfStatus: Status;
  selfIsOwner: boolean;
  selfIsAdmin: boolean;
  people: SidebarPerson[];
  teams: PublicTeamInfo[];
  areaLabelMap: Record<string, string>;
  activeThread: ActiveThread | null;
  onSelectThread: (thread: ActiveThread | null) => void;
  messagesByKey: Record<string, ChatRecord[]>;
  unreadByKey: Record<string, number>;
  chatError: string | null;
  onSendMessage: (thread: ActiveThread, body: string) => void;
  onChangeStatus: (status: Status) => void;
  onCopyInvite: () => void;
  onOpenProfile: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  onOpenManage?: () => void;
  onOpenDashboard: () => void;
  onRequestLeave: () => void;
  onWalkToPerson: (person: SidebarPerson) => void;
  onRemovePerson: (sessionId: string) => void;
  onAssignTeam: (sessionId: string, teamId: string | null) => void;
  onSetSpeaker: (sessionId: string, isSpeaker: boolean) => void;
}

const STATUS_DOT: Record<string, string> = {
  free: "bg-success",
  busy: "bg-danger",
  away: "bg-warning",
};

const STATUS_LABEL: Record<string, string> = {
  free: "Free",
  busy: "Busy",
  away: "Away",
};

function MiniAvatar({ id, size = 28 }: { id: number; size?: number }) {
  const scale = size / 32;
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full bg-surface-subtle ring-1 ring-border"
      style={{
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

export function threadStorageKey(
  thread: ActiveThread,
  currentAreaId: string,
  selfUserId: string,
): string {
  if (thread.kind === "nearby") return currentAreaId;
  if (thread.kind === "channel") {
    return thread.channelId === "ch-general" ? GENERAL_CHANNEL_ID : thread.channelId;
  }
  return dmAreaKey(selfUserId, thread.targetUserId);
}

export function OfficeSidebar({
  open,
  onToggleOpen,
  officeName,
  isDemo,
  zoneName,
  areaId,
  selfUserId,
  selfName,
  selfAvatarId,
  selfStatus,
  selfIsOwner,
  selfIsAdmin,
  people,
  teams,
  areaLabelMap,
  activeThread,
  onSelectThread,
  messagesByKey,
  unreadByKey,
  chatError,
  onSendMessage,
  onChangeStatus,
  onCopyInvite,
  onOpenProfile,
  onOpenSettings,
  onOpenShortcuts,
  onOpenManage,
  onOpenDashboard,
  onRequestLeave,
  onWalkToPerson,
  onRemovePerson,
  onAssignTeam,
  onSetSpeaker,
}: OfficeSidebarProps) {
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [lastThread, setLastThread] = useState<ActiveThread | null>(activeThread);
  if (activeThread && activeThread !== lastThread) {
    setLastThread(activeThread);
  }
  const visibleThread = activeThread ?? lastThread;
  const inThread = activeThread !== null;
  const endRef = useRef<HTMLDivElement>(null);

  const canManage = selfIsOwner || selfIsAdmin;

  const totalUnread = useMemo(
    () => Object.values(unreadByKey).reduce((sum, n) => sum + n, 0),
    [unreadByKey],
  );

  const nearbyPeople = useMemo(() => people.filter((p) => p.areaId === areaId), [people, areaId]);

  const accessibleTeams = useMemo(() => {
    const self = people.find((p) => p.isSelf);
    return teams.filter(
      (t) => t.accessMode === "everyone" || canManage || (self && self.teamId === t.id),
    );
  }, [teams, people, canManage]);

  const otherPeople = useMemo(() => people.filter((p) => !p.isSelf), [people]);

  const dmPartners = useMemo(() => {
    const byUserId = new Map<
      string,
      { userId: string; name: string; avatarId: number; status: string; online: boolean }
    >();
    for (const p of otherPeople) {
      byUserId.set(p.userId, {
        userId: p.userId,
        name: p.name,
        avatarId: p.avatarId,
        status: p.status,
        online: true,
      });
    }
    // Also include anyone we already have DM messages with
    for (const key of Object.keys(messagesByKey)) {
      if (!key.startsWith("dm:")) continue;
      const parts = key.slice(3).split(":");
      const otherId = parts[0] === selfUserId ? parts[1] : parts[0];
      if (!otherId || byUserId.has(otherId)) continue;
      const lastMsg = messagesByKey[key]?.at(-1);
      byUserId.set(otherId, {
        userId: otherId,
        name: lastMsg && lastMsg.userId === otherId ? lastMsg.displayName : "Colleague",
        avatarId: 0,
        status: "away",
        online: false,
      });
    }
    return [...byUserId.values()];
  }, [otherPeople, messagesByKey, selfUserId]);

  const groupedOnline = useMemo(() => {
    const q = search.trim().toLowerCase();
    const teamById = new Map(teams.map((t) => [t.id, t]));
    const filtered = people.filter((p) => {
      if (!q) return true;
      const teamName = teamById.get(p.teamId)?.name.toLowerCase() ?? "";
      return p.name.toLowerCase().includes(q) || teamName.includes(q);
    });
    const groups: { id: string; label: string; color: string; members: SidebarPerson[] }[] = [];
    const byTeam = new Map<string, SidebarPerson[]>();
    for (const p of filtered) {
      const key = p.teamId && teamById.has(p.teamId) ? p.teamId : "__none__";
      const list = byTeam.get(key) ?? [];
      list.push(p);
      byTeam.set(key, list);
    }
    for (const t of teams) {
      const list = byTeam.get(t.id);
      if (list && list.length > 0) {
        groups.push({ id: t.id, label: t.name, color: t.color, members: list });
      }
    }
    const none = byTeam.get("__none__");
    if (none && none.length > 0) {
      groups.push({
        id: "__none__",
        label: teams.length > 0 ? "No team" : "Everyone",
        color: "#71717a",
        members: none,
      });
    }
    return groups;
  }, [people, teams, search]);

  const activeKey = visibleThread ? threadStorageKey(visibleThread, areaId, selfUserId) : null;
  const activeMessages = activeKey ? (messagesByKey[activeKey] ?? []) : [];

  useEffect(() => {
    if (!open || !activeThread) return;
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [open, activeThread, activeMessages.length]);

  const officeMenuItems: MenuItem[] = useMemo(() => {
    const items: MenuItem[] = [
      {
        id: "profile",
        label: "Edit profile",
        icon: <User className="h-3.5 w-3.5" />,
        onSelect: onOpenProfile,
      },
      {
        id: "settings",
        label: "Settings",
        icon: <Settings className="h-3.5 w-3.5" />,
        onSelect: onOpenSettings,
      },
      {
        id: "invite",
        label: "Copy invite link",
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: onCopyInvite,
      },
      {
        id: "shortcuts",
        label: "Keyboard shortcuts",
        icon: <Keyboard className="h-3.5 w-3.5" />,
        onSelect: onOpenShortcuts,
      },
    ];
    if (canManage && onOpenManage) {
      items.splice(2, 0, {
        id: "manage",
        label: "Edit floor & teams",
        icon: <PencilRuler className="h-3.5 w-3.5" />,
        onSelect: onOpenManage,
      });
    }
    items.push(
      {
        id: "dashboard",
        label: "Dashboard",
        icon: <LayoutDashboard className="h-3.5 w-3.5" />,
        onSelect: onOpenDashboard,
      },
      {
        id: "leave",
        label: "Leave office",
        icon: <LogOut className="h-3.5 w-3.5" />,
        tone: "danger",
        onSelect: onRequestLeave,
      },
    );
    return items;
  }, [
    canManage,
    onCopyInvite,
    onOpenDashboard,
    onOpenManage,
    onOpenProfile,
    onOpenSettings,
    onOpenShortcuts,
    onRequestLeave,
  ]);

  const statusMenuItems: MenuItem[] = useMemo(
    () => [
      {
        id: "free",
        label: "Free — open to talk",
        icon: <span className="h-2 w-2 rounded-full bg-success" />,
        onSelect: () => onChangeStatus("free"),
      },
      {
        id: "busy",
        label: "Busy — blocks proximity audio",
        icon: <span className="h-2 w-2 rounded-full bg-danger" />,
        onSelect: () => onChangeStatus("busy"),
      },
      {
        id: "away",
        label: "Away",
        icon: <span className="h-2 w-2 rounded-full bg-warning" />,
        onSelect: () => onChangeStatus("away"),
      },
    ],
    [onChangeStatus],
  );

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendMessage(activeThread, trimmed);
    setDraft("");
  }

  // Collapsed state: slim top-left pill so the map gets 100% width while menus remain 1 click away
  if (!open) {
    return (
      <div
        data-testid="sidebar-collapsed"
        className="pointer-events-auto fixed left-3 top-3 z-30 flex items-center gap-1.5 rounded-[var(--radius-lg)] border border-border-strong bg-surface/95 px-2 py-1.5 text-fg shadow-[var(--shadow-md)] backdrop-blur-md"
      >
        <button
          type="button"
          data-testid="sidebar-expand"
          aria-label="Open sidebar"
          onClick={onToggleOpen}
          className="relative flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-fg-subtle transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <PanelLeftOpen className="h-4 w-4" />
          {totalUnread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white">
              {totalUnread > 9 ? "9+" : totalUnread}
            </span>
          )}
        </button>

        <Menu
          align="left"
          label="Office menu"
          items={officeMenuItems}
          trigger={
            <button
              type="button"
              data-testid="office-menu-trigger"
              className="flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-semibold text-fg transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="max-w-36 truncate">{officeName}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted" />
            </button>
          }
        />

        <span className="h-4 w-px bg-border" aria-hidden />
        <span className="flex items-center gap-1 px-1.5 text-[11px] text-muted">
          <MapPin className="h-3 w-3 text-accent" />
          <span className="max-w-28 truncate">{zoneName}</span>
        </span>
      </div>
    );
  }

  return (
    <aside
      data-testid="office-sidebar"
      aria-label="Office navigation and chat"
      className="z-30 flex h-full w-72 shrink-0 flex-col border-r border-border bg-surface text-fg"
    >
      {/* Top header: Office name menu + Invite + Collapse */}
      <div className="flex items-center justify-between gap-1.5 border-b border-border px-2.5 py-2.5">
        <Menu
          align="left"
          label="Office menu"
          items={officeMenuItems}
          className="min-w-0 flex-1"
          trigger={
            <button
              type="button"
              data-testid="office-menu-trigger"
              className="flex w-full min-w-0 items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-1 text-left transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="truncate text-sm font-semibold text-fg">{officeName}</span>
              {isDemo && (
                <Badge tone="accent" className="shrink-0">
                  Demo
                </Badge>
              )}
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
            </button>
          }
        />
        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="sm"
            variant="secondary"
            data-testid="sidebar-invite"
            onClick={onCopyInvite}
            className="h-7 gap-1 px-2 text-[11px]"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Invite
          </Button>
          <button
            type="button"
            data-testid="sidebar-collapse"
            aria-label="Collapse sidebar"
            onClick={onToggleOpen}
            className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-muted transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* My avatar & status row */}
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-subtle/60 px-3 py-2">
        <button
          type="button"
          data-testid="sidebar-profile"
          onClick={onOpenProfile}
          className="flex min-w-0 items-center gap-2 rounded-[var(--radius-sm)] py-0.5 pr-1 text-left transition hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div className="relative">
            <MiniAvatar id={selfAvatarId} size={28} />
            <span
              className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-surface ${STATUS_DOT[selfStatus] ?? "bg-success"}`}
            />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-fg">{selfName}</div>
            <div className="truncate text-[10px] text-muted">
              {STATUS_LABEL[selfStatus] ?? "Free"} ·{" "}
              {selfIsOwner ? "Owner" : selfIsAdmin ? "Admin" : "Member"}
            </div>
          </div>
        </button>

        <Menu
          align="right"
          label="Set status"
          items={statusMenuItems}
          trigger={
            <button
              type="button"
              data-testid="sidebar-status-trigger"
              className="flex items-center gap-1 rounded-[var(--radius-sm)] border border-border bg-surface px-2 py-1 text-[11px] font-medium text-fg-subtle transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className={`h-2 w-2 rounded-full ${STATUS_DOT[selfStatus] ?? "bg-success"}`} />
              <span>{STATUS_LABEL[selfStatus] ?? "Free"}</span>
            </button>
          }
        />
      </div>

      {/* Main content: smooth drill-down slide transition between Directory and Active Chat Thread */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {/* Directory pane */}
        <div
          aria-hidden={inThread}
          className={`absolute inset-0 flex flex-col gap-4 overflow-y-auto px-2.5 py-3 text-xs transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            inThread ? "pointer-events-none -translate-x-6 opacity-0" : "translate-x-0 opacity-100"
          }`}
        >
          {/* NEARBY section */}
          <section aria-label="Nearby">
            <div className="mb-1 flex items-center justify-between px-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
              <span>Nearby</span>
              <span className="truncate font-normal normal-case text-fg-subtle">{zoneName}</span>
            </div>
            <button
              type="button"
              data-testid="nav-nearby-chat"
              onClick={() => onSelectThread({ kind: "nearby" })}
              className="group flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-fg-subtle transition duration-150 hover:bg-surface-2 hover:text-fg active:scale-[0.98] active:bg-accent-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="flex items-center gap-2 truncate">
                <MessageSquare className="h-3.5 w-3.5 shrink-0 text-accent" />
                <span className="truncate font-medium">Nearby chat</span>
              </span>
              <span className="flex items-center gap-1">
                {(unreadByKey[areaId] ?? 0) > 0 && (
                  <Badge tone="accent">{unreadByKey[areaId]}</Badge>
                )}
                <ChevronRight className="h-3.5 w-3.5 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
              </span>
            </button>
            <div className="mt-1 flex flex-col gap-0.5 pl-2">
              {nearbyPeople.map((p) => (
                <div
                  key={p.sessionId}
                  className="flex items-center justify-between gap-1.5 rounded-[var(--radius-sm)] px-1.5 py-1 text-[11px] text-fg-subtle hover:bg-surface-hover"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[p.status] ?? "bg-muted"}`}
                    />
                    <span className="truncate">
                      {p.name}
                      {p.isSelf ? " (you)" : ""}
                    </span>
                  </span>
                  {!p.isSelf && (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectThread({ kind: "dm", targetUserId: p.userId, targetName: p.name })
                      }
                      className="text-[10px] text-accent hover:underline"
                    >
                      DM
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* CHANNELS section */}
          <section aria-label="Channels">
            <div className="mb-1 px-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
              Channels
            </div>
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                data-testid="nav-ch-announcements"
                onClick={() =>
                  onSelectThread({
                    kind: "channel",
                    channelId: ANNOUNCEMENTS_CHANNEL_ID,
                    label: "announcements",
                    readOnly: !canManage,
                  })
                }
                className="group flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-fg-subtle transition duration-150 hover:bg-surface-2 hover:text-fg active:scale-[0.98] active:bg-accent-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="flex items-center gap-2 truncate">
                  <Megaphone className="h-3.5 w-3.5 shrink-0 text-muted transition-colors group-hover:text-fg" />
                  <span className="truncate font-medium">announcements</span>
                </span>
                <span className="flex items-center gap-1">
                  {(unreadByKey[ANNOUNCEMENTS_CHANNEL_ID] ?? 0) > 0 && (
                    <Badge tone="accent">{unreadByKey[ANNOUNCEMENTS_CHANNEL_ID]}</Badge>
                  )}
                  <ChevronRight className="h-3.5 w-3.5 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
                </span>
              </button>

              <button
                type="button"
                data-testid="nav-ch-general"
                onClick={() =>
                  onSelectThread({
                    kind: "channel",
                    channelId: "ch-general",
                    label: "general",
                  })
                }
                className="group flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-fg-subtle transition duration-150 hover:bg-surface-2 hover:text-fg active:scale-[0.98] active:bg-accent-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="flex items-center gap-2 truncate">
                  <Hash className="h-3.5 w-3.5 shrink-0 text-muted transition-colors group-hover:text-fg" />
                  <span className="truncate font-medium">general</span>
                </span>
                <span className="flex items-center gap-1">
                  {(unreadByKey[GENERAL_CHANNEL_ID] ?? 0) > 0 && (
                    <Badge tone="accent">{unreadByKey[GENERAL_CHANNEL_ID]}</Badge>
                  )}
                  <ChevronRight className="h-3.5 w-3.5 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
                </span>
              </button>

              {accessibleTeams.map((team) => {
                const chId = teamChannelId(team.slug);
                const unread = unreadByKey[chId] ?? 0;
                return (
                  <button
                    key={team.id}
                    type="button"
                    data-testid={`nav-ch-${team.slug}`}
                    onClick={() =>
                      onSelectThread({
                        kind: "channel",
                        channelId: chId,
                        label: team.slug,
                      })
                    }
                    className="group flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-fg-subtle transition duration-150 hover:bg-surface-2 hover:text-fg active:scale-[0.98] active:bg-accent-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: team.color }}
                      />
                      <span className="truncate font-medium">{team.name}</span>
                      {team.accessMode === "team_only" && (
                        <Lock className="h-3 w-3 shrink-0 text-muted" aria-label="Team only" />
                      )}
                    </span>
                    <span className="flex items-center gap-1">
                      {unread > 0 && <Badge tone="accent">{unread}</Badge>}
                      <ChevronRight className="h-3.5 w-3.5 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* DIRECT MESSAGES section */}
          <section aria-label="Direct messages">
            <div className="mb-1 px-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
              Direct messages
            </div>
            {dmPartners.length === 0 ? (
              <p className="px-2 py-1 text-[11px] text-muted">No one else online to message yet.</p>
            ) : (
              <div className="flex flex-col gap-0.5">
                {dmPartners.map((partner) => {
                  const key = dmAreaKey(selfUserId, partner.userId);
                  const unread = unreadByKey[key] ?? 0;
                  return (
                    <button
                      key={partner.userId}
                      type="button"
                      data-testid={`nav-dm-${partner.userId}`}
                      onClick={() =>
                        onSelectThread({
                          kind: "dm",
                          targetUserId: partner.userId,
                          targetName: partner.name,
                        })
                      }
                      className="group flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-fg-subtle transition duration-150 hover:bg-surface-2 hover:text-fg active:scale-[0.98] active:bg-accent-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            partner.online
                              ? (STATUS_DOT[partner.status] ?? "bg-success")
                              : "bg-muted/40"
                          }`}
                        />
                        <span className="truncate font-medium">{partner.name}</span>
                      </span>
                      <span className="flex items-center gap-1">
                        {unread > 0 && <Badge tone="accent">{unread}</Badge>}
                        <ChevronRight className="h-3.5 w-3.5 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* ONLINE grouped by team */}
          <section aria-label="Online people">
            <div className="mb-1.5 flex items-center justify-between px-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
              <span className="flex items-center gap-1">
                <Users className="h-3 w-3" />
                Online
              </span>
              <span>{people.length}</span>
            </div>
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter people or teams…"
                aria-label="Filter people or teams"
                data-testid="people-search"
                className="w-full rounded-[var(--radius-sm)] border border-border bg-bg py-1 pl-8 pr-2.5 text-[11px] text-fg placeholder:text-muted focus:border-accent focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-2.5">
              {groupedOnline.map((group) => (
                <div key={group.id} className="flex flex-col gap-1">
                  <div className="flex items-center gap-1.5 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: group.color }}
                    />
                    <span className="truncate">{group.label}</span>
                    <span>({group.members.length})</span>
                  </div>
                  {group.members.map((p) => {
                    const personActions: MenuItem[] = [];
                    if (!p.isSelf) {
                      personActions.push(
                        {
                          id: "walk",
                          label: "Walk to person",
                          onSelect: () => onWalkToPerson(p),
                        },
                        {
                          id: "dm",
                          label: "Send direct message",
                          onSelect: () =>
                            onSelectThread({
                              kind: "dm",
                              targetUserId: p.userId,
                              targetName: p.name,
                            }),
                        },
                      );
                    }
                    if (selfIsOwner && !p.isSelf) {
                      personActions.push({
                        id: "speaker",
                        label: p.isSpeaker ? "Revoke Town Hall speaker" : "Make Town Hall speaker",
                        onSelect: () => onSetSpeaker(p.sessionId, !p.isSpeaker),
                      });
                      for (const t of teams) {
                        personActions.push({
                          id: `team-${t.id}`,
                          label: `Move to ${t.name}`,
                          onSelect: () => onAssignTeam(p.sessionId, t.id),
                        });
                      }
                      personActions.push({
                        id: "remove",
                        label: "Remove from office",
                        tone: "danger",
                        onSelect: () => onRemovePerson(p.sessionId),
                      });
                    }
                    return (
                      <div
                        key={p.sessionId}
                        className="flex items-center justify-between gap-1.5 rounded-[var(--radius-sm)] px-1.5 py-1 hover:bg-surface-hover"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="relative">
                            <MiniAvatar id={p.avatarId} size={22} />
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-1 ring-surface ${STATUS_DOT[p.status] ?? "bg-muted"}`}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-[11px] font-medium text-fg">
                              {p.name}
                              {p.isSelf ? " (you)" : ""}
                            </div>
                            <div className="truncate text-[10px] text-muted">
                              {areaLabelMap[p.areaId] ?? p.areaId}
                            </div>
                          </div>
                        </div>
                        {personActions.length > 0 && (
                          <Menu
                            align="right"
                            label={`Actions for ${p.name}`}
                            items={personActions}
                            trigger={
                              <button
                                type="button"
                                aria-label={`Actions for ${p.name}`}
                                className="rounded px-1.5 py-0.5 text-[11px] text-muted hover:bg-surface hover:text-fg"
                              >
                                ···
                              </button>
                            }
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Active chat thread pane (slides in smoothly from the right) */}
        <div
          aria-hidden={!inThread}
          data-testid={inThread ? "sidebar-thread" : undefined}
          className={`absolute inset-0 flex flex-col bg-surface transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            inThread
              ? "translate-x-0 opacity-100"
              : "pointer-events-none translate-x-full opacity-0"
          }`}
        >
          {visibleThread && (
            <>
              <div className="flex items-center gap-2 border-b border-border px-3 py-2">
                <button
                  type="button"
                  data-testid="thread-back"
                  aria-label="Back to channels"
                  tabIndex={inThread ? 0 : -1}
                  onClick={() => onSelectThread(null)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold text-fg">
                    {visibleThread.kind === "nearby"
                      ? `Nearby · ${zoneName}`
                      : visibleThread.kind === "channel"
                        ? `# ${visibleThread.label}`
                        : visibleThread.targetName}
                  </div>
                  <div className="truncate text-[10px] text-muted">
                    {visibleThread.kind === "nearby"
                      ? `${nearbyPeople.length} in ${zoneName}`
                      : visibleThread.kind === "channel" && visibleThread.readOnly
                        ? "Only owners and admins can post"
                        : visibleThread.kind === "dm"
                          ? "Direct message"
                          : "Channel history synced"}
                  </div>
                </div>
              </div>

              <div
                data-testid={inThread ? "chat-messages" : undefined}
                className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3 text-xs"
              >
                {activeMessages.length === 0 ? (
                  <p className="py-8 text-center text-[11px] text-muted">
                    No messages yet. Say hello!
                  </p>
                ) : (
                  activeMessages.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-col gap-0.5 rounded-[var(--radius-sm)] bg-surface-subtle px-2.5 py-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] text-muted">
                        <span className="truncate font-semibold text-fg">{m.displayName}</span>
                        <span className="shrink-0 tabular-nums">
                          {new Date(m.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <p className="break-words text-fg-subtle">{m.body}</p>
                    </div>
                  ))
                )}
                <div ref={endRef} />
              </div>

              {chatError && (
                <p
                  role="alert"
                  className="border-t border-danger/30 bg-danger-soft px-3 py-1.5 text-[11px] text-danger"
                >
                  {chatError}
                </p>
              )}

              {visibleThread.kind === "channel" && visibleThread.readOnly ? (
                <div className="border-t border-border bg-surface-subtle px-3 py-2.5 text-center text-[11px] text-muted">
                  Only the office owner and admins can post in #announcements.
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="flex gap-1.5 border-t border-border p-2.5">
                  <input
                    data-testid={inThread ? "chat-input" : undefined}
                    tabIndex={inThread ? 0 : -1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={CHAT_MAX_LENGTH}
                    placeholder={
                      visibleThread.kind === "nearby"
                        ? `Message ${zoneName}…`
                        : visibleThread.kind === "channel"
                          ? `Message #${visibleThread.label}…`
                          : `Message ${visibleThread.targetName}…`
                    }
                    aria-label="Chat message"
                    className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-border-strong bg-bg px-2.5 py-1.5 text-xs text-fg placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    tabIndex={inThread ? 0 : -1}
                    disabled={draft.trim() === ""}
                    aria-label="Send message"
                    className="h-8 w-8 shrink-0 px-0"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </Button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
