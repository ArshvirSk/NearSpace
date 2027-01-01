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

const FLOOR_BG: Record<FloorTheme, string> = {
  warm: "#dfd3be",
  slate: "#cfd6df",
  studio: "#e5e3dc",
};

const MAP_PREVIEW_SRC: Record<TemplateId, string> = {
  studio: "/assets/map-preview-studio.png",
  company: "/assets/map-preview-company.png",
  campus: "/assets/map-preview-campus.png",
};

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
 * Real pixel-accurate floorplan preview rendered directly from the baked Tiled map PNGs
 * for Studio, Company floor, and Campus. Never uses flat coloured boxes as furniture.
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
  const bg = FLOOR_BG[floorTheme] ?? FLOOR_BG.warm;
  const src = MAP_PREVIEW_SRC[templateId] ?? MAP_PREVIEW_SRC.company;
  const tplName = TEMPLATE_DEFINITIONS[templateId]?.name ?? "Office";

  return (
    <div
      className={`${className} relative w-full overflow-hidden rounded-xl border border-border`}
      style={{ background: bg }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={`${tplName} floorplan preview`}
        className="h-full w-full object-cover"
        style={{ imageRendering: "pixelated" }}
      />
      {interactive && onSelectSlot && (
        <svg
          viewBox={`0 0 ${map.widthPx} ${map.heightPx}`}
          className="absolute inset-0 h-full w-full"
          preserveAspectRatio="xMidYMid slice"
          aria-label={`${tplName} interactive slot selector`}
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
