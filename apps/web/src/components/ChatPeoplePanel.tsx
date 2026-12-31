"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CHAT_MAX_LENGTH, type ChatRecord, type PublicTeamInfo } from "@nearspace/shared";

export interface PersonItem {
  sessionId: string;
  name: string;
  avatarId: number;
  status: string;
  areaId: string;
  teamId: string;
  x: number;
  y: number;
  isOwner: boolean;
  isSpeaker: boolean;
  isSelf: boolean;
}

interface ChatPeoplePanelProps {
  open: boolean;
  onClose: () => void;
  activeTab?: "chat" | "people";
  onTabChange?: (tab: "chat" | "people") => void;
  zoneName: string;
  areaId: string;
  officeMessages: ChatRecord[];
  areaMessages: ChatRecord[];
  chatError: string | null;
  onSendChat: (scope: "office" | "area", body: string) => void;
  people: PersonItem[];
  teams: PublicTeamInfo[];
  areaLabelMap?: Record<string, string>;
  selfIsOwner: boolean;
  removedSomeone: boolean;
  onRemovePerson: (sessionId: string) => void;
  onWalkToPerson: (person: PersonItem) => void;
  onAssignTeam?: (sessionId: string, teamId: string | null) => void;
  onSetSpeaker?: (sessionId: string, isSpeaker: boolean) => void;
}

const STATUS_DOT: Record<string, string> = {
  free: "bg-emerald-500",
  busy: "bg-red-500",
  away: "bg-amber-400",
};

const AREA_LABEL: Record<string, string> = {
  open: "Open floor",
  "room-a": "Meeting room A",
  "room-b": "Meeting room B",
};

export function ChatPeoplePanel({
  open,
  onClose,
  activeTab,
  onTabChange,
  zoneName,
  areaId,
  officeMessages,
  areaMessages,
  chatError,
  onSendChat,
  people,
  teams,
  areaLabelMap,
  selfIsOwner,
  removedSomeone,
  onRemovePerson,
  onWalkToPerson,
  onAssignTeam,
  onSetSpeaker,
}: ChatPeoplePanelProps) {
  const [internalTab, setInternalTab] = useState<"chat" | "people">("chat");
  const tab = activeTab ?? internalTab;
  const setTab = (next: "chat" | "people") => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [scope, setScope] = useState<"office" | "area">("office");
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const messages = scope === "office" ? officeMessages : areaMessages;

  useEffect(() => {
    if (!open || tab !== "chat") return;
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [open, tab, scope, messages.length]);

  const groupedPeople = useMemo(() => {
    const q = search.trim().toLowerCase();
    const teamById = new Map(teams.map((t) => [t.id, t]));
    const filtered = people.filter((p) => {
      if (!q) return true;
      const teamName = teamById.get(p.teamId)?.name.toLowerCase() ?? "";
      return p.name.toLowerCase().includes(q) || teamName.includes(q);
    });

    const groups: { id: string; label: string; color: string; members: PersonItem[] }[] = [];
    const byTeam = new Map<string, PersonItem[]>();
    for (const p of filtered) {
      const key = p.teamId && teamById.has(p.teamId) ? p.teamId : "__unassigned__";
      const list = byTeam.get(key) ?? [];
      list.push(p);
      byTeam.set(key, list);
    }

    for (const t of teams) {
      const members = byTeam.get(t.id);
      if (members && members.length > 0) {
        groups.push({ id: t.id, label: t.name, color: t.color, members });
      }
    }
    const unassigned = byTeam.get("__unassigned__");
    if (unassigned && unassigned.length > 0) {
      groups.push({
        id: "__unassigned__",
        label: teams.length > 0 ? "No team" : "Everyone",
        color: "#71717a",
        members: unassigned,
      });
    }
    return groups;
  }, [people, teams, search]);

  if (!open) return null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendChat(scope, trimmed);
    setDraft("");
  }

  const areaTabLabel = areaId === "open" ? "Open floor" : zoneName;

  return (
    <aside
      data-testid="side-panel"
      aria-label="Chat and people"
      className="pointer-events-auto fixed bottom-20 right-4 top-4 z-30 flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-white/15 bg-zinc-900/95 text-white shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
        <div className="flex gap-1 text-xs">
          <button
            type="button"
            onClick={() => setTab("chat")}
            className={`rounded-md px-2.5 py-1 font-medium ${
              tab === "chat" ? "bg-white/20 text-white" : "text-white/70 hover:bg-white/10"
            }`}
          >
            Chat
          </button>
          <button
            type="button"
            data-testid="people-tab"
            onClick={() => setTab("people")}
            className={`rounded-md px-2.5 py-1 font-medium ${
              tab === "people" ? "bg-white/20 text-white" : "text-white/70 hover:bg-white/10"
            }`}
          >
            People ({people.length})
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close panel"
          className="rounded px-2 py-0.5 text-xs text-white/70 hover:bg-white/10 hover:text-white"
        >
          ×
        </button>
      </div>

      {tab === "chat" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex gap-1 border-b border-white/10 px-3 py-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setScope("office")}
              className={`rounded px-2 py-0.5 ${
                scope === "office" ? "bg-accent text-white" : "bg-white/10 text-white/80"
              }`}
            >
              Office-wide
            </button>
            <button
              type="button"
              onClick={() => setScope("area")}
              className={`rounded px-2 py-0.5 ${
                scope === "area" ? "bg-accent text-white" : "bg-white/10 text-white/80"
              }`}
            >
              {areaTabLabel}
            </button>
          </div>

          <div
            data-testid="chat-messages"
            className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3 text-xs"
          >
            {messages.length === 0 ? (
              <p className="py-6 text-center text-white/50">
                No messages in {scope === "office" ? "office chat" : areaTabLabel} yet.
              </p>
            ) : (
              messages.map((m) => (
                <div key={m.id} className="flex flex-col gap-0.5 rounded bg-white/5 px-2.5 py-1.5">
                  <div className="flex items-center justify-between text-[10px] text-white/60">
                    <span className="font-medium text-white/90">{m.displayName}</span>
                    <span>
                      {new Date(m.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <p className="break-words text-white/90">{m.body}</p>
                </div>
              ))
            )}
            <div ref={endRef} />
          </div>

          {chatError && (
            <p
              role="alert"
              className="border-t border-amber-400/30 bg-amber-500/15 px-3 py-1.5 text-[11px] text-amber-200"
            >
              {chatError}
            </p>
          )}

          <form onSubmit={submit} className="flex gap-2 border-t border-white/10 p-2.5">
            <input
              data-testid="chat-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={CHAT_MAX_LENGTH}
              placeholder={`Message ${scope === "office" ? "everyone" : areaTabLabel}…`}
              aria-label="Chat message"
              className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-white/40 focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              disabled={draft.trim() === ""}
              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
            >
              Send
            </button>
          </form>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3 text-xs">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search people or teams…"
            aria-label="Search people"
            data-testid="people-search"
            className="rounded-lg border border-white/20 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-white/40 focus:border-accent focus:outline-none"
          />

          {removedSomeone && (
            <div className="rounded-lg border border-amber-400/40 bg-amber-500/15 p-2 text-[11px] text-amber-100">
              A removed guest can return with a new anonymous session.{" "}
              <Link href="/dashboard" className="underline">
                Reset the invite link
              </Link>{" "}
              to block re-entry.
            </div>
          )}

          {groupedPeople.length === 0 ? (
            <p className="py-6 text-center text-white/50">No matching people.</p>
          ) : (
            groupedPeople.map((group) => (
              <div key={group.id} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-white/60">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: group.color }} />
                  <span>{group.label}</span>
                  <span className="text-white/40">({group.members.length})</span>
                </div>
                {group.members.map((p) => (
                  <div
                    key={p.sessionId}
                    className="flex flex-col gap-1.5 rounded-lg bg-white/5 px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${STATUS_DOT[p.status] ?? "bg-zinc-400"}`}
                            title={p.status}
                          />
                          <span className="truncate font-medium">
                            {p.name}
                            {p.isSelf ? " (you)" : ""}
                          </span>
                          {p.isOwner && (
                            <span className="rounded bg-accent/30 px-1.5 py-0.5 text-[9px] font-medium text-blue-200">
                              Owner
                            </span>
                          )}
                          {p.isSpeaker && (
                            <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-[9px] font-medium text-amber-200">
                              Speaker
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[10px] text-white/60">
                          {areaLabelMap?.[p.areaId] ?? AREA_LABEL[p.areaId] ?? "Open floor"} ·{" "}
                          {p.status}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {!p.isSelf && (
                          <button
                            type="button"
                            onClick={() => onWalkToPerson(p)}
                            className="rounded border border-white/25 px-2 py-1 text-[10px] text-white/90 hover:bg-white/15"
                          >
                            Walk to
                          </button>
                        )}
                        {selfIsOwner && onSetSpeaker && !p.isOwner && (
                          <button
                            type="button"
                            onClick={() => onSetSpeaker(p.sessionId, !p.isSpeaker)}
                            className={`rounded border px-2 py-1 text-[10px] ${
                              p.isSpeaker
                                ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
                                : "border-white/20 text-white/80 hover:bg-white/10"
                            }`}
                          >
                            {p.isSpeaker ? "Unset speaker" : "Speaker"}
                          </button>
                        )}
                        {selfIsOwner && !p.isSelf && (
                          <button
                            type="button"
                            onClick={() => onRemovePerson(p.sessionId)}
                            className="rounded border border-red-400/50 px-2 py-1 text-[10px] text-red-200 hover:bg-red-600/30"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                    {selfIsOwner && teams.length > 0 && onAssignTeam && (
                      <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-1.5 text-[10px] text-white/65">
                        <span>Assign team:</span>
                        <select
                          aria-label={`Assign team for ${p.name}`}
                          value={p.teamId}
                          onChange={(e) => onAssignTeam(p.sessionId, e.target.value || null)}
                          className="rounded border border-white/15 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-white"
                        >
                          <option value="">No team</option>
                          {teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      )}
    </aside>
  );
}
