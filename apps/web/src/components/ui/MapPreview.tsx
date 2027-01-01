"use client";

import {
  TEMPLATE_DEFINITIONS,
  getMapForTemplate,
  resolveOfficeSlots,
  type FloorTheme,
  type LayoutConfig,
  type PublicTeamInfo,
  type TemplateId,
} from "@nearspace/shared";

const FLOOR_BG: Record<FloorTheme, { bg: string; corridor: string; wall: string }> = {
  warm: { bg: "#dfd3be", corridor: "#e8decb", wall: "#4b4036" },
  slate: { bg: "#cfd6df", corridor: "#dce2ea", wall: "#333c4a" },
  studio: { bg: "#e5e3dc", corridor: "#efeee9", wall: "#3f3f46" },
};

function shortLabel(name: string): string {
  if (name === "Meeting room A") return "Room A";
  if (name === "Meeting room B") return "Room B";
  if (name === "Focus Zone") return "Focus";
  if (name === "Cafeteria") return "Cafe";
  return name.length > 11 ? `${name.slice(0, 10)}…` : name;
}

export interface MapPreviewProps {
  templateId: TemplateId;
  floorTheme?: FloorTheme;
  teams?: PublicTeamInfo[];
  layoutConfig?: LayoutConfig;
  className?: string;
  interactive?: boolean;
  selectedSlotId?: string | null;
  onSelectSlot?: (slotId: string) => void;
}

/**
 * Architectural top-down floorplan preview rendered directly from the real
 * template slots, furniture zones, team colors, and closed-room walls.
 */
export function MapPreview({
  templateId,
  floorTheme = "warm",
  teams = [],
  layoutConfig = { slots: {} },
  className = "h-32",
  interactive = false,
  selectedSlotId = null,
  onSelectSlot,
}: MapPreviewProps) {
  const map = getMapForTemplate(templateId);
  const slots = resolveOfficeSlots(templateId, layoutConfig, teams);
  const palette = FLOOR_BG[floorTheme] ?? FLOOR_BG.warm;

  // Render Studio directly from its real baked map PNG so Dashboard & Create Wizard
  // thumbnails show the exact hand-designed Studio floorplan, never flat coloured boxes.
  if (templateId === "studio") {
    return (
      <div
        className={`${className} relative w-full overflow-hidden rounded-xl border border-border`}
        style={{ background: palette.bg }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/assets/map-preview-studio.png"
          alt="Studio floorplan preview"
          className="h-full w-full object-cover"
          style={{ imageRendering: "pixelated" }}
        />
        {interactive && onSelectSlot && (
          <svg
            viewBox={`0 0 ${map.widthPx} ${map.heightPx}`}
            className="absolute inset-0 h-full w-full"
            preserveAspectRatio="xMidYMid slice"
          >
            {slots.map((s) => {
              const selected = selectedSlotId === s.id;
              return (
                <rect
                  key={s.id}
                  x={s.x + 4}
                  y={s.y + 4}
                  width={Math.max(16, s.width - 8)}
                  height={Math.max(16, s.height - 8)}
                  rx={8}
                  fill={selected ? "rgba(37,99,235,0.22)" : "transparent"}
                  stroke={selected ? "#2563eb" : "rgba(255,255,255,0.25)"}
                  strokeWidth={selected ? 8 : 3}
                  onClick={() => onSelectSlot(s.id)}
                  className="cursor-pointer"
                />
              );
            })}
          </svg>
        )}
      </div>
    );
  }

  return (
    <svg
      viewBox={`0 0 ${map.widthPx} ${map.heightPx}`}
      className={`${className} w-full rounded-xl border border-border`}
      style={{ background: palette.bg }}
      aria-label={`${TEMPLATE_DEFINITIONS[templateId].name} floorplan preview`}
    >
      {/* Subtle floor plank/tile grid */}
      <defs>
        <pattern
          id={`grid-${templateId}-${floorTheme}`}
          width="64"
          height="64"
          patternUnits="userSpaceOnUse"
        >
          <path d="M 64 0 L 0 0 0 64" fill="none" stroke="rgba(0,0,0,0.05)" strokeWidth="2" />
        </pattern>
      </defs>
      <rect width="1536" height="1024" fill={`url(#grid-${templateId}-${floorTheme})`} />

      {/* Outer office walls */}
      <rect
        x="16"
        y="16"
        width="1504"
        height="992"
        rx="16"
        fill="none"
        stroke={palette.wall}
        strokeWidth="24"
      />

      {/* Slots with real furniture silhouettes */}
      {slots.map((s) => {
        const pad = 14;
        const rx = s.x + pad;
        const ry = s.y + pad;
        const rw = Math.max(40, s.width - pad * 2);
        const rh = Math.max(40, s.height - pad * 2);
        const selected = selectedSlotId === s.id;

        return (
          <g
            key={s.id}
            onClick={interactive && onSelectSlot ? () => onSelectSlot(s.id) : undefined}
            className={interactive ? "cursor-pointer" : undefined}
          >
            {/* Area rug / carpet */}
            <rect
              x={rx}
              y={ry}
              width={rw}
              height={rh}
              rx={16}
              fill={s.color}
              fillOpacity={s.isClosed ? 0.24 : 0.18}
              stroke={selected ? "#2563eb" : s.isClosed ? palette.wall : s.color}
              strokeWidth={selected ? 14 : s.isClosed ? 10 : 4}
              strokeDasharray={s.isClosed ? undefined : "10 6"}
            />

            {/* Furniture cues by spaceType */}
            {(s.spaceType === "meeting_small" || s.spaceType === "meeting_large") && (
              <g opacity="0.65">
                <rect
                  x={rx + rw * 0.28}
                  y={ry + rh * 0.34}
                  width={rw * 0.44}
                  height={rh * 0.32}
                  rx={12}
                  fill="#5c4938"
                />
              </g>
            )}
            {s.spaceType === "team" && (
              <g opacity="0.5">
                <rect x={rx + 24} y={ry + 28} width={rw * 0.32} height={24} rx={4} fill="#6b5643" />
                <rect
                  x={rx + rw * 0.56}
                  y={ry + 28}
                  width={rw * 0.32}
                  height={24}
                  rx={4}
                  fill="#6b5643"
                />
                <rect
                  x={rx + 24}
                  y={ry + rh - 52}
                  width={rw * 0.32}
                  height={24}
                  rx={4}
                  fill="#6b5643"
                />
                <rect
                  x={rx + rw * 0.56}
                  y={ry + rh - 52}
                  width={rw * 0.32}
                  height={24}
                  rx={4}
                  fill="#6b5643"
                />
              </g>
            )}
            {(s.spaceType === "lounge" || s.spaceType === "cafeteria") && (
              <g opacity="0.55">
                <rect
                  x={rx + rw * 0.22}
                  y={ry + rh * 0.28}
                  width={rw * 0.56}
                  height={22}
                  rx={8}
                  fill="#3b7a57"
                />
                <rect
                  x={rx + rw * 0.32}
                  y={ry + rh * 0.56}
                  width={rw * 0.36}
                  height={24}
                  rx={6}
                  fill="#8c6d4f"
                />
              </g>
            )}
            {s.spaceType === "reception" && (
              <g opacity="0.6">
                <rect
                  x={rx + rw * 0.25}
                  y={ry + rh * 0.38}
                  width={rw * 0.5}
                  height={28}
                  rx={6}
                  fill="#7a5d42"
                />
              </g>
            )}

            {/* Door gap indicator on closed rooms */}
            {s.isClosed && (
              <rect
                x={rx + rw / 2 - 28}
                y={ry + rh - 7}
                width={56}
                height={14}
                rx={4}
                fill="#93c5fd"
              />
            )}

            {/* Readable pill label */}
            <rect
              x={rx + rw / 2 - Math.min(rw * 0.44, 118)}
              y={ry + rh / 2 - 24}
              width={Math.min(rw * 0.88, 236)}
              height={48}
              rx={12}
              fill="rgba(255,255,255,0.88)"
            />
            <text
              x={rx + rw / 2}
              y={ry + rh / 2 + 12}
              textAnchor="middle"
              fontSize="34"
              fontWeight="700"
              fill="#18191b"
            >
              {shortLabel(s.name)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
