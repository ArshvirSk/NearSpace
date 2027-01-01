"use client";

import { Crosshair, Home, Map as MapIcon, Minus, PencilRuler, Plus } from "lucide-react";
import { Tooltip } from "./ui";

interface OfficeRightRailProps {
  canEditFloor: boolean;
  manageOpen: boolean;
  onToggleManage: () => void;
  minimapOpen: boolean;
  onToggleMinimap: () => void;
  onGoHome: () => void;
  onFindMe: () => void;
  zoom?: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
}

export function OfficeRightRail({
  canEditFloor,
  manageOpen,
  onToggleManage,
  minimapOpen,
  onToggleMinimap,
  onGoHome,
  onFindMe,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomFit,
}: OfficeRightRailProps) {
  return (
    <nav
      data-testid="office-right-rail"
      aria-label="Map tools"
      className="pointer-events-auto fixed right-3 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-1 rounded-[var(--radius-lg)] border border-border-strong bg-surface/95 p-1.5 text-fg shadow-[var(--shadow-md)] backdrop-blur-md"
    >
      {canEditFloor && (
        <>
          <Tooltip content="Edit floor & teams" side="left">
            <button
              type="button"
              data-testid="manage-toggle"
              aria-label="Edit floor"
              aria-pressed={manageOpen}
              onClick={onToggleManage}
              className={`flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                manageOpen
                  ? "bg-accent text-white"
                  : "text-fg-subtle hover:bg-surface-hover hover:text-fg"
              }`}
            >
              <PencilRuler className="h-4 w-4" />
            </button>
          </Tooltip>
          <span className="my-0.5 h-px w-6 bg-border" aria-hidden />
        </>
      )}

      <Tooltip content="Toggle minimap (G)" side="left">
        <button
          type="button"
          data-testid="map-toggle"
          aria-label="Toggle minimap"
          aria-pressed={minimapOpen}
          onClick={onToggleMinimap}
          className={`flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            minimapOpen
              ? "bg-accent-soft text-accent"
              : "text-fg-subtle hover:bg-surface-hover hover:text-fg"
          }`}
        >
          <MapIcon className="h-4 w-4" />
        </button>
      </Tooltip>

      <Tooltip content="Walk to home spot" side="left">
        <button
          type="button"
          data-testid="btn-home-spot"
          aria-label="Walk to home spot"
          onClick={onGoHome}
          className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] text-fg-subtle transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Home className="h-4 w-4" />
        </button>
      </Tooltip>

      <Tooltip content="Find me" side="left">
        <button
          type="button"
          data-testid="btn-find-me"
          aria-label="Find me"
          onClick={onFindMe}
          className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] text-fg-subtle transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Crosshair className="h-4 w-4" />
        </button>
      </Tooltip>

      <span className="my-0.5 h-px w-6 bg-border" aria-hidden />

      <div
        data-testid="map-zoom-controls"
        className="flex flex-col items-center gap-0.5"
        aria-label="Zoom controls"
      >
        <Tooltip content="Zoom in" side="left">
          <button
            type="button"
            aria-label="Zoom in"
            onClick={onZoomIn}
            className="flex h-8 w-9 items-center justify-center rounded-[var(--radius-sm)] text-fg-subtle transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Plus className="h-4 w-4" />
          </button>
        </Tooltip>

        <Tooltip content="Fit map to view" side="left">
          <button
            type="button"
            aria-label="Fit map"
            onClick={onZoomFit}
            className="flex h-7 w-9 items-center justify-center rounded-[var(--radius-sm)] text-[10px] font-medium tabular-nums text-muted transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {zoom ? `${zoom.toFixed(1)}×` : "Fit"}
          </button>
        </Tooltip>

        <Tooltip content="Zoom out" side="left">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={onZoomOut}
            className="flex h-8 w-9 items-center justify-center rounded-[var(--radius-sm)] text-fg-subtle transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Minus className="h-4 w-4" />
          </button>
        </Tooltip>
      </div>
    </nav>
  );
}
