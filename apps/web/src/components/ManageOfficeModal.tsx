"use client";

import { useState } from "react";
import {
  TEAM_NAME_MAX_LENGTH,
  TEMPLATE_DEFINITIONS,
  resolveOfficeSlots,
  type AccessMode,
  type LayoutConfig,
  type PublicTeamInfo,
  type SpaceType,
  type TemplateId,
} from "@nearspace/shared";

const TEAM_COLORS = [
  "#2f6fed",
  "#c66527",
  "#3d5d82",
  "#409c62",
  "#947738",
  "#7c3aed",
  "#0ea5e9",
  "#ec4899",
];

const SPACE_TYPE_LABELS: Record<SpaceType, string> = {
  team: "Team area",
  meeting_small: "Meeting room (small)",
  meeting_large: "Meeting room (large)",
  focus: "Focus zone",
  lounge: "Lounge",
  cafeteria: "Cafeteria",
  town_hall: "Town hall",
  reception: "Reception",
};

interface ManageOfficeModalProps {
  open: boolean;
  onClose: () => void;
  inviteCode?: string;
  templateId: TemplateId;
  teams: PublicTeamInfo[];
  layoutConfig: LayoutConfig;
  onCreateTeam: (input: {
    name: string;
    color: string;
    isClosed: boolean;
    accessMode: AccessMode;
    slotId: string | null;
  }) => void;
  onUpdateTeam: (input: {
    teamId: string;
    name?: string;
    color?: string;
    isClosed?: boolean;
    accessMode?: AccessMode;
    slotId?: string | null;
  }) => void;
  onDeleteTeam: (teamId: string) => void;
  onUpdateSlot: (input: {
    slotId: string;
    name?: string;
    spaceType?: SpaceType;
    color?: string;
    teamId?: string | null;
    isClosed?: boolean;
    accessMode?: AccessMode;
  }) => void;
}

export function ManageOfficeModal({
  open,
  onClose,
  inviteCode,
  templateId,
  teams,
  layoutConfig,
  onCreateTeam,
  onUpdateTeam,
  onDeleteTeam,
  onUpdateSlot,
}: ManageOfficeModalProps) {
  const [tab, setTab] = useState<"teams" | "spaces">("teams");
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(TEAM_COLORS[0]!);
  const [newClosed, setNewClosed] = useState(false);
  const [newAccess, setNewAccess] = useState<AccessMode>("everyone");
  const [newSlotId, setNewSlotId] = useState<string>("");
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  if (!open) return null;

  const tpl = TEMPLATE_DEFINITIONS[templateId] ?? TEMPLATE_DEFINITIONS.company;
  const resolvedSlots = resolveOfficeSlots(templateId, layoutConfig, teams);
  const editableSlots = resolvedSlots.filter((s) => s.editable);

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreateTeam({
      name: trimmed,
      color: newColor,
      isClosed: newClosed,
      accessMode: newClosed ? newAccess : "everyone",
      slotId: newSlotId || null,
    });
    setNewName("");
    setNewSlotId("");
    setNewClosed(false);
    setNewAccess("everyone");
  }

  async function copyTeamLink(slug: string) {
    if (!inviteCode) return;
    const url = `${window.location.origin}/o/${inviteCode}?team=${encodeURIComponent(slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug((c) => (c === slug ? null : c)), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manage office teams and spaces"
      data-testid="manage-office-modal"
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-zinc-900 text-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold">Manage office · {tpl.name}</h2>
            <p className="text-[11px] text-white/60">
              Changes apply live to everyone in the office.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close manage modal"
            className="rounded-lg px-2 py-1 text-sm text-white/70 hover:bg-white/10 hover:text-white"
          >
            ×
          </button>
        </div>

        <div className="flex gap-2 border-b border-white/10 px-5 py-2 text-xs">
          <button
            type="button"
            onClick={() => setTab("teams")}
            className={`rounded-lg px-3 py-1.5 font-medium ${
              tab === "teams"
                ? "bg-accent text-white"
                : "bg-white/10 text-white/75 hover:bg-white/15"
            }`}
          >
            Teams ({teams.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("spaces")}
            className={`rounded-lg px-3 py-1.5 font-medium ${
              tab === "spaces"
                ? "bg-accent text-white"
                : "bg-white/10 text-white/75 hover:bg-white/15"
            }`}
          >
            Spaces ({editableSlots.length})
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 text-xs">
          {tab === "teams" ? (
            <div className="flex flex-col gap-5">
              <form
                onSubmit={handleCreate}
                className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5"
              >
                <p className="font-medium text-white/90">Add a team</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    maxLength={TEAM_NAME_MAX_LENGTH}
                    placeholder="Team name (e.g. Sales)"
                    aria-label="New team name"
                    className="rounded-lg border border-white/20 bg-black/40 px-3 py-1.5 text-white placeholder:text-white/40"
                  />
                  <select
                    value={newSlotId}
                    onChange={(e) => setNewSlotId(e.target.value)}
                    aria-label="Assign area slot"
                    className="rounded-lg border border-white/20 bg-zinc-800 px-2.5 py-1.5 text-white"
                  >
                    <option value="">No area slot yet</option>
                    {editableSlots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({SPACE_TYPE_LABELS[s.spaceType]})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {TEAM_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Color ${c}`}
                        onClick={() => setNewColor(c)}
                        style={{ backgroundColor: c }}
                        className={`h-5 w-5 rounded-full border-2 ${
                          newColor === c ? "border-white scale-110" : "border-transparent"
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={newClosed}
                        onChange={(e) => setNewClosed(e.target.checked)}
                      />
                      Closed area
                    </label>
                    {newClosed && (
                      <select
                        value={newAccess}
                        onChange={(e) => setNewAccess(e.target.value as AccessMode)}
                        className="rounded border border-white/20 bg-zinc-800 px-2 py-1 text-[11px]"
                      >
                        <option value="everyone">Everyone can enter</option>
                        <option value="team_only">Team only</option>
                      </select>
                    )}
                    <button
                      type="submit"
                      disabled={newName.trim() === ""}
                      className="rounded-lg bg-accent px-3 py-1.5 font-medium text-white disabled:opacity-40"
                    >
                      Add team
                    </button>
                  </div>
                </div>
              </form>

              <div className="flex flex-col gap-2.5">
                {teams.length === 0 ? (
                  <p className="py-6 text-center text-white/50">No teams configured yet.</p>
                ) : (
                  teams.map((t) => {
                    const assignedSlot = resolvedSlots.find((s) => s.teamId === t.id);
                    return (
                      <div
                        key={t.id}
                        className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/5 p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              aria-label={`Color for ${t.name}`}
                              value={t.color}
                              onChange={(e) =>
                                onUpdateTeam({ teamId: t.id, color: e.target.value })
                              }
                              className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
                            />
                            <input
                              defaultValue={t.name}
                              maxLength={TEAM_NAME_MAX_LENGTH}
                              aria-label={`Rename ${t.name}`}
                              onBlur={(e) => {
                                const v = e.target.value.trim();
                                if (v && v !== t.name) onUpdateTeam({ teamId: t.id, name: v });
                              }}
                              className="w-40 rounded border border-white/15 bg-black/30 px-2 py-1 font-medium text-white"
                            />
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/60">
                              slug: {t.slug}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {inviteCode && t.accessMode === "everyone" && (
                              <button
                                type="button"
                                onClick={() => void copyTeamLink(t.slug)}
                                className="rounded border border-white/20 px-2 py-1 text-[10px] hover:bg-white/10"
                              >
                                {copiedSlug === t.slug ? "Copied" : "Copy invite"}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteTeam(t.id)}
                              className="rounded border border-red-400/40 px-2 py-1 text-[10px] text-red-300 hover:bg-red-500/20"
                            >
                              Delete
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-white/80">
                          <label className="flex items-center gap-1.5">
                            Slot:
                            <select
                              value={assignedSlot?.id ?? ""}
                              onChange={(e) =>
                                onUpdateTeam({
                                  teamId: t.id,
                                  slotId: e.target.value || null,
                                })
                              }
                              className="rounded border border-white/15 bg-zinc-800 px-2 py-0.5 text-[11px]"
                            >
                              <option value="">Unassigned</option>
                              {editableSlots.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.defaultName}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={t.isClosed}
                              onChange={(e) =>
                                onUpdateTeam({
                                  teamId: t.id,
                                  isClosed: e.target.checked,
                                  accessMode: e.target.checked ? t.accessMode : "everyone",
                                })
                              }
                            />
                            Closed
                          </label>
                          {t.isClosed && (
                            <select
                              value={t.accessMode}
                              onChange={(e) =>
                                onUpdateTeam({
                                  teamId: t.id,
                                  accessMode: e.target.value as AccessMode,
                                })
                              }
                              className="rounded border border-white/15 bg-zinc-800 px-2 py-0.5 text-[11px]"
                            >
                              <option value="everyone">Everyone</option>
                              <option value="team_only">Team only</option>
                            </select>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {editableSlots.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="color"
                      aria-label={`Slot color for ${s.name}`}
                      value={s.color}
                      onChange={(e) => onUpdateSlot({ slotId: s.id, color: e.target.value })}
                      className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
                    />
                    <input
                      defaultValue={s.name}
                      maxLength={48}
                      aria-label={`Slot name for ${s.id}`}
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        if (v && v !== s.name) onUpdateSlot({ slotId: s.id, name: v });
                      }}
                      className="w-36 rounded border border-white/15 bg-black/30 px-2 py-1 font-medium text-white"
                    />
                    <select
                      value={s.spaceType}
                      aria-label={`Space type for ${s.id}`}
                      onChange={(e) =>
                        onUpdateSlot({ slotId: s.id, spaceType: e.target.value as SpaceType })
                      }
                      className="rounded border border-white/15 bg-zinc-800 px-2 py-1 text-[11px]"
                    >
                      {(Object.keys(SPACE_TYPE_LABELS) as SpaceType[])
                        .filter((st) => st !== "reception")
                        .map((st) => (
                          <option key={st} value={st}>
                            {SPACE_TYPE_LABELS[st]}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={s.teamId ?? ""}
                      aria-label={`Assigned team for ${s.id}`}
                      onChange={(e) =>
                        onUpdateSlot({ slotId: s.id, teamId: e.target.value || null })
                      }
                      className="rounded border border-white/15 bg-zinc-800 px-2 py-1 text-[11px]"
                    >
                      <option value="">No team</option>
                      {teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
