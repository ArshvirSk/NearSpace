"use client";

import { useEffect, useRef, useState } from "react";
import {
  TEAM_NAME_MAX_LENGTH,
  TEMPLATE_DEFINITIONS,
  resolveOfficeSlots,
  type AccessMode,
  type FloorTheme,
  type LayoutConfig,
  type PublicTeamInfo,
  type SpaceType,
  type TemplateId,
} from "@nearspace/shared";
import { MapPreview } from "@/components/ui/MapPreview";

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
  floorTheme?: FloorTheme;
  teams: PublicTeamInfo[];
  layoutConfig: LayoutConfig;
  selectedSlotId?: string | null;
  onSelectSlot?: (slotId: string | null) => void;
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

/**
 * Live-map Manage Office side panel. Docked on the right so the owner sees
 * the live map and can click any area directly on the map to edit it.
 */
export function ManageOfficeModal({
  open,
  onClose,
  inviteCode,
  templateId,
  floorTheme = "warm",
  teams,
  layoutConfig,
  selectedSlotId = null,
  onSelectSlot,
  onCreateTeam,
  onUpdateTeam,
  onDeleteTeam,
  onUpdateSlot,
}: ManageOfficeModalProps) {
  const [rawTab, setRawTab] = useState<"spaces" | "teams">("spaces");
  const tab = selectedSlotId ? "spaces" : rawTab;
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(TEAM_COLORS[0]!);
  const [newClosed, setNewClosed] = useState(false);
  const [newAccess, setNewAccess] = useState<AccessMode>("everyone");
  const [newSlotId, setNewSlotId] = useState<string>("");
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [slotColorDraft, setSlotColorDraft] = useState<Record<string, string>>({});
  const colorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (colorTimerRef.current) clearTimeout(colorTimerRef.current);
    };
  }, []);

  function scheduleSlotColor(slotId: string, color: string) {
    setSlotColorDraft((prev) => ({ ...prev, [slotId]: color }));
    if (colorTimerRef.current) clearTimeout(colorTimerRef.current);
    colorTimerRef.current = setTimeout(() => {
      onUpdateSlot({ slotId, color });
    }, 250);
  }

  if (!open) return null;

  const tpl = TEMPLATE_DEFINITIONS[templateId] ?? TEMPLATE_DEFINITIONS.company;
  const resolvedSlots = resolveOfficeSlots(templateId, layoutConfig, teams);
  const editableSlots = resolvedSlots.filter((s) => s.editable);
  const activeSlot =
    (selectedSlotId ? editableSlots.find((s) => s.id === selectedSlotId) : null) ??
    editableSlots[0] ??
    null;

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
      // Ignore clipboard failures in restricted contexts.
    }
  }

  return (
    <aside
      role="dialog"
      aria-label="Manage office"
      data-testid="manage-office-panel"
      className="pointer-events-auto fixed bottom-20 right-4 top-4 z-30 flex w-[min(92vw,390px)] flex-col overflow-hidden rounded-2xl border border-white/15 bg-zinc-900/95 text-white shadow-2xl backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Manage office</h2>
          <p className="text-[11px] text-white/60">
            {tpl.name} · Click any area on the live map to edit it
          </p>
        </div>
        <button
          type="button"
          aria-label="Close manage office"
          onClick={onClose}
          className="rounded-lg border border-white/15 px-2.5 py-1 text-xs text-white/80 hover:bg-white/10"
        >
          Done
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-white/10 px-4 py-2 text-xs">
        <button
          type="button"
          onClick={() => setRawTab("spaces")}
          className={`rounded-lg px-3 py-1.5 font-medium ${
            tab === "spaces" ? "bg-accent text-white" : "text-white/70 hover:bg-white/10"
          }`}
        >
          Spaces ({editableSlots.length})
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectSlot?.(null);
            setRawTab("teams");
          }}
          className={`rounded-lg px-3 py-1.5 font-medium ${
            tab === "teams" ? "bg-accent text-white" : "text-white/70 hover:bg-white/10"
          }`}
        >
          Teams ({teams.length})
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 text-xs">
        {tab === "spaces" ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-white/70">
                Select an area (click here or on the live map)
              </span>
              <MapPreview
                templateId={templateId}
                floorTheme={floorTheme}
                teams={teams}
                layoutConfig={layoutConfig}
                interactive
                selectedSlotId={activeSlot?.id ?? null}
                onSelectSlot={(id) => {
                  if (editableSlots.some((s) => s.id === id)) {
                    onSelectSlot?.(id);
                  }
                }}
                className="h-36"
              />
            </div>

            {/* Area pills */}
            <div className="flex flex-wrap gap-1.5">
              {editableSlots.map((slot) => {
                const selected = activeSlot?.id === slot.id;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => onSelectSlot?.(slot.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                      selected
                        ? "border-accent bg-accent/25 text-white"
                        : "border-white/15 bg-white/5 text-white/75 hover:bg-white/10"
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: slot.color }}
                    />
                    {slot.name}
                  </button>
                );
              })}
            </div>

            {/* Selected slot editor */}
            {activeSlot && (
              <div className="flex flex-col gap-3 rounded-xl border border-white/15 bg-white/[0.04] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-white/60">
                    Editing area
                  </span>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/80">
                    {activeSlot.isClosed ? "Closed room" : "Open floor"}
                  </span>
                </div>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-white/70">Area name</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label={`Color for ${activeSlot.name}`}
                      value={slotColorDraft[activeSlot.id] ?? activeSlot.color}
                      onChange={(e) => scheduleSlotColor(activeSlot.id, e.target.value)}
                      onBlur={(e) => {
                        if (colorTimerRef.current) clearTimeout(colorTimerRef.current);
                        if (e.target.value !== activeSlot.color) {
                          onUpdateSlot({ slotId: activeSlot.id, color: e.target.value });
                        }
                      }}
                      className="h-8 w-8 cursor-pointer rounded border-0 bg-transparent"
                    />
                    <input
                      key={activeSlot.id}
                      defaultValue={activeSlot.name}
                      aria-label={`Name for ${activeSlot.name}`}
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        if (v && v !== activeSlot.name) {
                          onUpdateSlot({ slotId: activeSlot.id, name: v });
                        }
                      }}
                      maxLength={40}
                      className="flex-1 rounded-lg border border-white/20 bg-zinc-800 px-2.5 py-1.5 text-xs text-white focus:border-accent focus:outline-none"
                    />
                  </div>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-white/70">Space type</span>
                  <select
                    aria-label={`Space type for ${activeSlot.name}`}
                    value={activeSlot.spaceType}
                    onChange={(e) =>
                      onUpdateSlot({
                        slotId: activeSlot.id,
                        spaceType: e.target.value as SpaceType,
                      })
                    }
                    className="rounded-lg border border-white/20 bg-zinc-800 px-2.5 py-1.5 text-xs text-white"
                  >
                    {(Object.keys(SPACE_TYPE_LABELS) as SpaceType[])
                      .filter((st) => st !== "reception")
                      .map((st) => (
                        <option key={st} value={st}>
                          {SPACE_TYPE_LABELS[st]}
                        </option>
                      ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-white/70">Assigned team</span>
                  <select
                    aria-label={`Team for ${activeSlot.name}`}
                    value={activeSlot.teamId ?? ""}
                    onChange={(e) =>
                      onUpdateSlot({
                        slotId: activeSlot.id,
                        teamId: e.target.value || null,
                      })
                    }
                    className="rounded-lg border border-white/20 bg-zinc-800 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="">No team assigned</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 text-white/85">
                    <input
                      type="checkbox"
                      checked={activeSlot.isClosed}
                      onChange={(e) =>
                        onUpdateSlot({
                          slotId: activeSlot.id,
                          isClosed: e.target.checked,
                          accessMode: e.target.checked ? activeSlot.accessMode : "everyone",
                        })
                      }
                    />
                    Closed walls &amp; private audio
                  </label>
                  {activeSlot.isClosed && (
                    <select
                      aria-label={`Access for ${activeSlot.name}`}
                      value={activeSlot.accessMode}
                      onChange={(e) =>
                        onUpdateSlot({
                          slotId: activeSlot.id,
                          accessMode: e.target.value as AccessMode,
                        })
                      }
                      className="rounded-lg border border-white/20 bg-zinc-800 px-2 py-1 text-xs text-white"
                    >
                      <option value="everyone">Everyone can enter</option>
                      <option value="team_only">Team only (knock to enter)</option>
                    </select>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {/* Create Team Form */}
            <form
              onSubmit={handleCreate}
              className="flex flex-col gap-3 rounded-xl border border-white/15 bg-white/[0.04] p-3"
            >
              <div className="font-semibold">Add team</div>
              <div className="flex items-center gap-2">
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={TEAM_NAME_MAX_LENGTH}
                  placeholder="Team name (e.g. Support)"
                  className="flex-1 rounded-lg border border-white/20 bg-zinc-800 px-2.5 py-1.5 text-white placeholder:text-white/40 focus:border-accent focus:outline-none"
                />
                <input
                  type="color"
                  aria-label="Team color"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  className="h-8 w-8 cursor-pointer rounded border-0 bg-transparent"
                />
              </div>
              <select
                value={newSlotId}
                onChange={(e) => setNewSlotId(e.target.value)}
                aria-label="Assign area slot"
                className="rounded-lg border border-white/20 bg-zinc-800 px-2.5 py-1.5 text-white"
              >
                <option value="">Assign area (optional)</option>
                {editableSlots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-white/80">
                  <input
                    type="checkbox"
                    checked={newClosed}
                    onChange={(e) => setNewClosed(e.target.checked)}
                  />
                  Closed room
                </label>
                {newClosed && (
                  <select
                    value={newAccess}
                    onChange={(e) => setNewAccess(e.target.value as AccessMode)}
                    className="rounded-lg border border-white/20 bg-zinc-800 px-2 py-1 text-white"
                  >
                    <option value="everyone">Everyone can enter</option>
                    <option value="team_only">Team only</option>
                  </select>
                )}
                <button
                  type="submit"
                  disabled={newName.trim() === ""}
                  title={newName.trim() === "" ? "Enter a team name first" : undefined}
                  className="ml-auto rounded-lg bg-accent px-3 py-1.5 font-medium text-white hover:opacity-90 disabled:opacity-40"
                >
                  + Add team
                </button>
              </div>
            </form>

            {/* Existing Teams */}
            <div className="flex flex-col gap-2">
              {teams.length === 0 ? (
                <p className="py-4 text-center text-white/50">
                  No teams yet. Add one above to organize neighborhoods.
                </p>
              ) : (
                teams.map((t) => {
                  const assignedSlot = resolvedSlots.find((s) => s.teamId === t.id);
                  return (
                    <div
                      key={t.id}
                      className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          aria-label={`Color for ${t.name}`}
                          value={t.color}
                          onChange={(e) => onUpdateTeam({ teamId: t.id, color: e.target.value })}
                          className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
                        />
                        <input
                          defaultValue={t.name}
                          aria-label={`Rename ${t.name}`}
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            if (v && v !== t.name) onUpdateTeam({ teamId: t.id, name: v });
                          }}
                          maxLength={TEAM_NAME_MAX_LENGTH}
                          className="min-w-0 flex-1 rounded border border-white/15 bg-zinc-800 px-2 py-1 text-white"
                        />
                        <button
                          type="button"
                          onClick={() => onDeleteTeam(t.id)}
                          className="rounded border border-red-400/40 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/20"
                        >
                          Remove
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <select
                          aria-label={`Assigned area for ${t.name}`}
                          value={assignedSlot?.id ?? ""}
                          onChange={(e) =>
                            onUpdateTeam({
                              teamId: t.id,
                              slotId: e.target.value || null,
                            })
                          }
                          className="rounded border border-white/15 bg-zinc-800 px-2 py-1 text-white"
                        >
                          <option value="">Unassigned</option>
                          {editableSlots.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        {inviteCode && t.accessMode === "everyone" && (
                          <button
                            type="button"
                            onClick={() => void copyTeamLink(t.slug)}
                            className="rounded border border-white/20 px-2 py-1 text-white/80 hover:bg-white/10"
                          >
                            {copiedSlug === t.slug ? "Copied!" : "Copy team link"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
