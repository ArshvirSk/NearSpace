"use client";

import { ASSETS, getCatalogItem, tilesV2, type Direction, type FloorData } from "@nearspace/shared";
import { MousePointer2, RotateCcw, SlidersHorizontal, Trash2, UploadCloud, X } from "lucide-react";
import { Badge, Button } from "./ui";

const TILE_INDEX = tilesV2.index as Record<string, number>;
const SHEET_COLS = 24;
const SHEET_W = 768;
const SHEET_H = 320;

function CatalogThumbnail({
  catalogId,
  rotation,
  color,
}: {
  catalogId: string;
  rotation: Direction;
  color: string;
}) {
  const item = getCatalogItem(catalogId);
  if (!item) return null;
  const keys = item.tileKeys(rotation, color);
  const scale = item.widthTiles >= 3 ? 1 : 1.5;
  const tilePx = 32 * scale;
  return (
    <div
      className="inline-grid shrink-0"
      style={{
        gridTemplateColumns: `repeat(${item.widthTiles}, ${tilePx}px)`,
        gridTemplateRows: `repeat(${item.heightTiles}, ${tilePx}px)`,
      }}
      aria-hidden
    >
      {keys.map((k, idx) => {
        const ti = TILE_INDEX[k];
        if (ti === undefined) return <span key={idx} style={{ width: tilePx, height: tilePx }} />;
        const sx = (ti % SHEET_COLS) * tilePx;
        const sy = Math.floor(ti / SHEET_COLS) * tilePx;
        return (
          <span
            key={idx}
            style={{
              width: tilePx,
              height: tilePx,
              backgroundImage: `url(${ASSETS.tileset})`,
              backgroundSize: `${SHEET_W * scale}px ${SHEET_H * scale}px`,
              backgroundPosition: `-${sx}px -${sy}px`,
              imageRendering: "pixelated",
            }}
          />
        );
      })}
    </div>
  );
}

interface FloorEditorPanelProps {
  open: boolean;
  draft: FloorData | null;
  dirty: boolean;
  publishing: boolean;
  publishError: string | null;
  tool: "select" | "place";
  catalogId: string | null;
  color: string;
  selectedId: string | null;
  onClose: () => void;
  onOpenAreasAndTeams: () => void;
  onSelectTool: (tool: "select" | "place", catalogId?: string | null, color?: string) => void;
  onChangeSelectedColor: (color: string) => void;
  onDeleteSelected: () => void;
  onDiscard: () => void;
  onPublish: () => void;
}

export function FloorEditorPanel({
  open,
  draft,
  dirty,
  publishing,
  publishError,
  tool,
  catalogId,
  color,
  selectedId,
  onClose,
  onOpenAreasAndTeams,
  onSelectTool,
  onChangeSelectedColor,
  onDeleteSelected,
  onDiscard,
  onPublish,
}: FloorEditorPanelProps) {
  if (!open || !draft) return null;

  const sofa = getCatalogItem("sofa_3seat")!;
  const selectedObj = selectedId
    ? (draft.placedObjects.find((o) => o.id === selectedId) ?? null)
    : null;
  const selectedItem = selectedObj ? getCatalogItem(selectedObj.catalogId) : null;

  return (
    <aside
      data-testid="floor-editor-panel"
      aria-label="Floor editor"
      className="pointer-events-auto fixed bottom-0 right-0 top-0 z-30 flex w-80 max-w-[calc(100vw-2rem)] flex-col border-l border-border bg-surface text-fg shadow-[var(--shadow-lg)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-fg">Floor editor</h2>
            {dirty && <Badge tone="warning">Draft</Badge>}
          </div>
          <p className="text-[11px] text-muted">Click map to place · Drag to move</p>
        </div>
        <button
          type="button"
          aria-label="Close floor editor"
          data-testid="editor-close"
          onClick={onClose}
          className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-muted transition hover:bg-surface-2 hover:text-fg"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Mode toolbar */}
      <div className="flex items-center gap-1.5 border-b border-border px-4 py-2.5">
        <button
          type="button"
          data-testid="editor-tool-select"
          onClick={() => onSelectTool("select", null)}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-xs font-medium transition ${
            tool === "select"
              ? "border-accent bg-accent-soft text-accent"
              : "border-border bg-surface text-fg-subtle hover:bg-surface-2"
          }`}
        >
          <MousePointer2 className="h-3.5 w-3.5" />
          Select &amp; Move
        </button>
        <button
          type="button"
          data-testid="editor-open-areas"
          onClick={onOpenAreasAndTeams}
          className="flex items-center gap-1 rounded-[var(--radius-sm)] border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-subtle transition hover:bg-surface-2 hover:text-fg"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Areas
        </button>
      </div>

      {/* Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 text-xs">
        {/* Catalog item card — Step 1 vertical slice: 3-Seat Sofa */}
        <section aria-label="Furniture catalog" className="flex flex-col gap-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Seating
          </div>
          <div
            className={`flex flex-col gap-2.5 rounded-[var(--radius-md)] border p-3 transition ${
              tool === "place" && catalogId === sofa.id
                ? "border-accent bg-accent-soft/40 ring-1 ring-accent"
                : "border-border bg-surface-subtle/50 hover:border-border-strong"
            }`}
          >
            <button
              type="button"
              data-testid="catalog-item-sofa_3seat"
              onClick={() =>
                onSelectTool(
                  "place",
                  sofa.id,
                  sofa.colors.some((c) => c.id === color) ? color : sofa.colors[0]!.id,
                )
              }
              className="flex w-full flex-col items-center gap-2 text-left focus-visible:outline-none"
            >
              <div className="flex h-14 w-full items-center justify-center rounded-[var(--radius-sm)] bg-surface p-2">
                <CatalogThumbnail
                  catalogId={sofa.id}
                  rotation="down"
                  color={sofa.colors.some((c) => c.id === color) ? color : sofa.colors[0]!.id}
                />
              </div>
              <div className="flex w-full items-center justify-between">
                <span className="font-semibold text-fg">{sofa.name}</span>
                <span className="text-[10px] text-muted">3×1 · 3 seats</span>
              </div>
            </button>

            <div className="flex items-center justify-between border-t border-border pt-2">
              <span className="text-[11px] text-muted">Colour</span>
              <div className="flex items-center gap-1.5">
                {sofa.colors.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={c.label}
                    title={c.label}
                    data-testid={`catalog-color-${c.id}`}
                    onClick={() => onSelectTool("place", sofa.id, c.id)}
                    className={`h-5 w-5 rounded-full border transition ${
                      color === c.id && tool === "place"
                        ? "scale-110 border-fg ring-2 ring-accent"
                        : "border-border-strong hover:scale-105"
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Selected placed object inspector */}
        {selectedObj && selectedItem && (
          <section
            data-testid="editor-selected-panel"
            aria-label="Selected item"
            className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-accent/40 bg-accent-soft/20 p-3"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-fg">{selectedItem.name}</span>
              <span className="font-mono text-[10px] text-muted">
                ({selectedObj.tx}, {selectedObj.ty})
              </span>
            </div>
            <p className="text-[11px] text-muted">
              Drag directly on the map in Select mode to move it.
            </p>
            {selectedItem.colors.length > 1 && (
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-muted">Colour</span>
                <div className="flex items-center gap-1.5">
                  {selectedItem.colors.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-label={`Change colour to ${c.label}`}
                      onClick={() => onChangeSelectedColor(c.id)}
                      className={`h-5 w-5 rounded-full border transition ${
                        selectedObj.color === c.id
                          ? "scale-110 border-fg ring-2 ring-accent"
                          : "border-border-strong"
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
              </div>
            )}
            <Button
              variant="danger"
              size="sm"
              data-testid="editor-delete-selected"
              onClick={onDeleteSelected}
              className="w-full gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete item
            </Button>
          </section>
        )}

        {/* Placed items count summary */}
        <div className="rounded-[var(--radius-sm)] border border-border bg-surface-subtle/50 px-3 py-2 text-[11px] text-muted">
          Placed items on floor: <strong className="text-fg">{draft.placedObjects.length}</strong>
        </div>

        {publishError && (
          <p
            role="alert"
            data-testid="editor-publish-error"
            className="rounded-[var(--radius-sm)] border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] text-danger"
          >
            {publishError}
          </p>
        )}
      </div>

      {/* Footer: Discard & Publish */}
      <div className="flex items-center gap-2 border-t border-border bg-surface px-4 py-3">
        <Button
          variant="secondary"
          size="sm"
          disabled={!dirty || publishing}
          data-testid="editor-discard"
          onClick={onDiscard}
          className="gap-1"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Discard
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={!dirty || publishing}
          data-testid="editor-publish"
          onClick={onPublish}
          className="flex-1 gap-1.5"
        >
          <UploadCloud className="h-3.5 w-3.5" />
          {publishing ? "Publishing…" : "Publish"}
        </Button>
      </div>
    </aside>
  );
}
