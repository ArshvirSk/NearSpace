"use client";

import {
  getMapForTemplate,
  resolveOfficeSlots,
  type LayoutConfig,
  type PublicTeamInfo,
  type ResolvedSlot,
  type TemplateId,
} from "@nearspace/shared";
import type { PersonItem } from "@/components/ChatPeoplePanel";

interface MinimapProps {
  open: boolean;
  onToggle: () => void;
  templateId: TemplateId;
  teams: PublicTeamInfo[];
  layoutConfig: LayoutConfig;
  selfPos: { x: number; y: number } | null;
  people: PersonItem[];
  onJumpToSlot: (slot: ResolvedSlot) => void;
}

function formatMinimapLabel(name: string): string {
  const lower = name.toLowerCase();
  if (lower.startsWith("meeting room ")) return `Room ${name.slice(13).trim()}`;
  if (lower === "focus zone") return "Focus";
  if (lower === "cafeteria") return "Cafe";
  return name;
}

function labelFontSize(name: string, slotWidthPx: number): number {
  // Fit full label inside slot width without ever truncating with "…".
  const usable = Math.max(80, slotWidthPx - 36);
  const est = Math.floor((usable / Math.max(4, name.length)) * 1.55);
  return Math.max(24, Math.min(42, est));
}

export function Minimap({
  open,
  onToggle,
  templateId,
  teams,
  layoutConfig,
  selfPos,
  people,
  onJumpToSlot,
}: MinimapProps) {
  const map = getMapForTemplate(templateId);
  const slots = resolveOfficeSlots(templateId, layoutConfig, teams);

  if (!open) {
    return (
      <button
        type="button"
        data-testid="minimap-toggle"
        onClick={onToggle}
        title="Show minimap (G)"
        className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900/90 px-3 py-1.5 text-[11px] font-medium text-white shadow-lg backdrop-blur hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 fill-current" aria-hidden>
          <path d="M2 4.5 7 2.5l6 2 5-2v13l-5 2-6-2-5 2v-13Zm6 0.5v9.8l4 1.3V6.3L8 5Z" />
        </svg>
        Map
      </button>
    );
  }

  return (
    <div
      data-testid="minimap"
      aria-label="Office minimap"
      className="pointer-events-auto flex w-64 flex-col gap-1.5 rounded-xl border border-white/15 bg-zinc-900/92 p-2 text-white shadow-2xl backdrop-blur"
    >
      <div className="flex items-center justify-between px-1 text-[10px]">
        <span className="font-semibold text-white/90">Minimap · Click area to walk</span>
        <button
          type="button"
          data-testid="minimap-toggle"
          onClick={onToggle}
          aria-label="Hide minimap"
          className="rounded px-1.5 py-0.5 text-white/60 hover:bg-white/10 hover:text-white"
        >
          ×
        </button>
      </div>

      <svg
        viewBox={`0 0 ${map.widthPx} ${map.heightPx}`}
        className="w-full rounded-lg border border-white/10 bg-[#2d2620]"
      >
        {slots.map((slot) => (
          <g
            key={slot.id}
            role="button"
            tabIndex={0}
            aria-label={`Walk to ${slot.name}`}
            onClick={() => onJumpToSlot(slot)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onJumpToSlot(slot);
              }
            }}
            className="cursor-pointer opacity-90 transition hover:opacity-100"
          >
            <rect
              x={slot.x + 8}
              y={slot.y + 8}
              width={Math.max(24, slot.width - 16)}
              height={Math.max(24, slot.height - 16)}
              rx={16}
              fill={slot.color}
              fillOpacity={slot.isClosed ? 0.38 : 0.25}
              stroke={slot.color}
              strokeWidth={slot.isClosed ? 10 : 5}
            />
            <text
              x={slot.x + slot.width / 2}
              y={slot.y + slot.height / 2 + 10}
              textAnchor="middle"
              fontSize={labelFontSize(formatMinimapLabel(slot.name), slot.width)}
              fontWeight="700"
              fill="#ffffff"
              fillOpacity="0.94"
              style={{ pointerEvents: "none" }}
            >
              {formatMinimapLabel(slot.name)}
            </text>
          </g>
        ))}

        {/* Other people dots */}
        {people
          .filter((p) => !p.isSelf)
          .map((p) => (
            <circle
              key={p.sessionId}
              cx={p.x}
              cy={p.y}
              r={24}
              fill={p.status === "busy" ? "#ef4444" : p.status === "away" ? "#f59e0b" : "#34d399"}
              stroke="#18181b"
              strokeWidth={8}
            />
          ))}

        {/* Self dot */}
        {selfPos && (
          <g>
            <circle cx={selfPos.x} cy={selfPos.y} r={42} fill="#2f6fed" fillOpacity={0.35} />
            <circle
              cx={selfPos.x}
              cy={selfPos.y}
              r={24}
              fill="#ffffff"
              stroke="#2f6fed"
              strokeWidth={10}
            />
          </g>
        )}
      </svg>
    </div>
  );
}
