"use client";

import { useMemo, useState } from "react";
import {
  ASSETS,
  CATALOG_ITEMS,
  FLOOR_BRUSH_OPTIONS,
  PROP_ROW,
  ROOM_PREFABS,
  getCatalogItem,
  tilesV2,
  type CatalogCategory,
  type Direction,
  type EditorLockPayload,
  type FloorData,
  type FloorVersion,
} from "@nearspace/shared";
import {
  BrickWall,
  Clipboard,
  Copy,
  DoorClosed,
  Eraser,
  History,
  LayoutGrid,
  Lock,
  MousePointer2,
  PaintBucket,
  Redo2,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
  UploadCloud,
  X,
} from "lucide-react";
import { Badge, Button, Tooltip } from "./ui";

const TILE_INDEX = tilesV2.index as Record<string, number>;
const SHEET_COLS = 16;
const SHEET_W = 512;
const SHEET_H = 256;
const PROPS_W = 192;
const PROPS_H = 480;

const CATEGORY_TABS: { id: "all" | CatalogCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "seating", label: "Seating" },
  { id: "tables", label: "Tables" },
  { id: "decor", label: "Decor" },
  { id: "plants", label: "Plants" },
  { id: "rugs", label: "Rugs" },
  { id: "ground", label: "Ground" },
  { id: "activities", label: "Activities" },
];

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

  if (item.layer === "object" && item.interaction) {
    const row = (PROP_ROW as Record<string, number>)[item.interaction.kind];
    if (row === undefined) return null;
    const scale = 1.25;
    const px = 32 * scale;
    return (
      <span
        aria-hidden
        className="inline-block shrink-0"
        style={{
          width: px,
          height: px,
          backgroundImage: `url(${ASSETS.props})`,
          backgroundSize: `${PROPS_W * scale}px ${PROPS_H * scale}px`,
          backgroundPosition: `0px -${row * px}px`,
          imageRendering: "pixelated",
        }}
      />
    );
  }

  const keys = item.tileKeys(rotation, color);
  const scale = item.widthTiles >= 3 ? 0.9 : item.heightTiles >= 2 ? 0.95 : 1.35;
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

export type FloorEditorTool =
  "select" | "place" | "paint_floor" | "draw_wall" | "erase_wall" | "place_prefab";

interface FloorEditorPanelProps {
  open: boolean;
  draft: FloorData | null;
  dirty: boolean;
  publishing: boolean;
  publishError: string | null;
  editorLock: EditorLockPayload | null;
  selfSessionId: string;
  versions: FloorVersion[];
  tool: FloorEditorTool;
  catalogId: string | null;
  rotation: Direction;
  color: string;
  floorBrushKey: string;
  wallBrushKind: "glass" | "solid";
  prefabId: string | null;
  selectedIds: string[];
  canUndo: boolean;
  canRedo: boolean;
  hasClipboard: boolean;
  onClose: () => void;
  onOpenAreasAndTeams: () => void;
  onSelectTool: (
    tool: FloorEditorTool,
    catalogId?: string | null,
    color?: string,
    rotation?: Direction,
    opts?: {
      floorBrushKey?: string;
      wallBrushKind?: "glass" | "solid";
      prefabId?: string | null;
    },
  ) => void;
  onUndo: () => void;
  onRedo: () => void;
  onRotateSelected: () => void;
  onChangeSelectedColor: (color: string) => void;
  onCopySelected: () => void;
  onPasteClipboard: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onRestoreVersion: (version: FloorVersion) => void;
  onResetToTemplate: () => void;
  onDiscard: () => void;
  onPublish: () => void;
}

export function FloorEditorPanel({
  open,
  draft,
  dirty,
  publishing,
  publishError,
  editorLock,
  selfSessionId,
  versions,
  tool,
  catalogId,
  rotation,
  color,
  floorBrushKey,
  wallBrushKind,
  prefabId,
  selectedIds,
  canUndo,
  canRedo,
  hasClipboard,
  onClose,
  onOpenAreasAndTeams,
  onSelectTool,
  onUndo,
  onRedo,
  onRotateSelected,
  onChangeSelectedColor,
  onCopySelected,
  onPasteClipboard,
  onDuplicateSelected,
  onDeleteSelected,
  onRestoreVersion,
  onResetToTemplate,
  onDiscard,
  onPublish,
}: FloorEditorPanelProps) {
  const [panelTab, setPanelTab] = useState<"catalog" | "rooms" | "history">("catalog");
  const [category, setCategory] = useState<"all" | CatalogCategory>("all");
  const [query, setQuery] = useState("");

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CATALOG_ITEMS.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [category, query]);

  if (!open || !draft) return null;

  const lockedByOther = Boolean(
    editorLock?.holderSessionId && editorLock.holderSessionId !== selfSessionId,
  );
  const selectedObjs = draft.placedObjects.filter((o) => selectedIds.includes(o.id));
  const singleSelected = selectedObjs.length === 1 ? selectedObjs[0]! : null;
  const singleItem = singleSelected ? getCatalogItem(singleSelected.catalogId) : null;
  const activeCatalogItem = catalogId ? getCatalogItem(catalogId) : null;

  return (
    <aside
      data-testid="floor-editor-panel"
      aria-label="Floor editor"
      className="pointer-events-auto fixed bottom-0 right-0 top-0 z-30 flex w-84 max-w-[calc(100vw-2rem)] flex-col border-l border-border bg-surface text-fg shadow-[var(--shadow-lg)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-fg">Floor editor</h2>
            {dirty && <Badge tone="warning">Draft</Badge>}
          </div>
          <p className="text-[11px] text-muted">Shift-click multi-select · R rotate · Del remove</p>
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

      {/* Editor Lock Warning */}
      {lockedByOther && (
        <div
          role="alert"
          data-testid="editor-lock-banner"
          className="flex items-center gap-2 border-b border-warning/30 bg-warning-soft px-4 py-2 text-[11px] text-fg"
        >
          <Lock className="h-3.5 w-3.5 shrink-0 text-warning" />
          <span>
            <strong>{editorLock?.holderName}</strong> is currently editing the floor. Publishing is
            locked until they finish.
          </span>
        </div>
      )}

      {/* Top Tabs + Undo/Redo/Paste toolbar */}
      <div className="flex items-center justify-between gap-1 border-b border-border px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="editor-tab-catalog"
            onClick={() => setPanelTab("catalog")}
            className={`rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium transition ${
              panelTab === "catalog"
                ? "bg-accent-soft text-accent"
                : "text-fg-subtle hover:bg-surface-2 hover:text-fg"
            }`}
          >
            Furniture
          </button>
          <button
            type="button"
            data-testid="editor-tab-rooms"
            onClick={() => setPanelTab("rooms")}
            className={`flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium transition ${
              panelTab === "rooms"
                ? "bg-accent-soft text-accent"
                : "text-fg-subtle hover:bg-surface-2 hover:text-fg"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Rooms
          </button>
          <button
            type="button"
            data-testid="editor-tab-history"
            onClick={() => setPanelTab("history")}
            className={`flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium transition ${
              panelTab === "history"
                ? "bg-accent-soft text-accent"
                : "text-fg-subtle hover:bg-surface-2 hover:text-fg"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            History
          </button>
          <button
            type="button"
            data-testid="editor-open-areas"
            onClick={onOpenAreasAndTeams}
            className="flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-1 text-xs font-medium text-fg-subtle transition hover:bg-surface-2 hover:text-fg"
            title="Manage areas and teams"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-0.5">
          <Tooltip content="Undo (Ctrl+Z)" side="bottom">
            <button
              type="button"
              data-testid="editor-undo"
              aria-label="Undo"
              disabled={!canUndo}
              onClick={onUndo}
              className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-fg-subtle transition hover:bg-surface-2 hover:text-fg disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          <Tooltip content="Redo (Ctrl+Y)" side="bottom">
            <button
              type="button"
              data-testid="editor-redo"
              aria-label="Redo"
              disabled={!canRedo}
              onClick={onRedo}
              className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-fg-subtle transition hover:bg-surface-2 hover:text-fg disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          <Tooltip content="Paste (Ctrl+V)" side="bottom">
            <button
              type="button"
              data-testid="editor-paste"
              aria-label="Paste"
              disabled={!hasClipboard}
              onClick={onPasteClipboard}
              className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-fg-subtle transition hover:bg-surface-2 hover:text-fg disabled:opacity-35"
            >
              <Clipboard className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5 text-xs">
        {panelTab === "rooms" ? (
          <div className="flex flex-col gap-4" data-testid="editor-rooms-panel">
            {/* Floor Paint Brushes */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  <PaintBucket className="h-3.5 w-3.5" />
                  Paint floor
                </span>
                {tool === "paint_floor" && <Badge tone="accent">Active</Badge>}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {FLOOR_BRUSH_OPTIONS.map((b) => {
                  const active = tool === "paint_floor" && floorBrushKey === b.tileKey;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      data-testid={`floor-brush-${b.id}`}
                      onClick={() =>
                        onSelectTool("paint_floor", null, undefined, undefined, {
                          floorBrushKey: b.tileKey,
                        })
                      }
                      className={`flex items-center gap-2 rounded-[var(--radius-sm)] border px-2.5 py-2 text-left text-[11px] font-medium transition ${
                        active
                          ? "border-accent bg-accent-soft/50 text-accent ring-1 ring-accent"
                          : "border-border bg-surface-subtle/40 text-fg hover:border-border-strong"
                      }`}
                    >
                      <span
                        className="h-4 w-4 shrink-0 rounded border border-border-strong"
                        style={{ backgroundColor: b.hex }}
                      />
                      <span className="truncate">{b.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Wall Draw & Erase */}
            <section className="flex flex-col gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <BrickWall className="h-3.5 w-3.5" />
                Walls
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  data-testid="wall-brush-glass"
                  onClick={() =>
                    onSelectTool("draw_wall", null, undefined, undefined, {
                      wallBrushKind: "glass",
                    })
                  }
                  className={`flex flex-col items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-2 text-[11px] font-medium transition ${
                    tool === "draw_wall" && wallBrushKind === "glass"
                      ? "border-accent bg-accent-soft/50 text-accent ring-1 ring-accent"
                      : "border-border bg-surface-subtle/40 text-fg hover:border-border-strong"
                  }`}
                >
                  <BrickWall className="h-3.5 w-3.5" />
                  Glass
                </button>
                <button
                  type="button"
                  data-testid="wall-brush-solid"
                  onClick={() =>
                    onSelectTool("draw_wall", null, undefined, undefined, {
                      wallBrushKind: "solid",
                    })
                  }
                  className={`flex flex-col items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-2 text-[11px] font-medium transition ${
                    tool === "draw_wall" && wallBrushKind === "solid"
                      ? "border-accent bg-accent-soft/50 text-accent ring-1 ring-accent"
                      : "border-border bg-surface-subtle/40 text-fg hover:border-border-strong"
                  }`}
                >
                  <BrickWall className="h-3.5 w-3.5" />
                  Solid
                </button>
                <button
                  type="button"
                  data-testid="wall-brush-erase"
                  onClick={() => onSelectTool("erase_wall", null)}
                  className={`flex flex-col items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-2 text-[11px] font-medium transition ${
                    tool === "erase_wall"
                      ? "border-warning bg-warning-soft text-fg ring-1 ring-warning"
                      : "border-border bg-surface-subtle/40 text-fg hover:border-border-strong"
                  }`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  Erase
                </button>
              </div>
              <p className="text-[10px] text-muted">
                Click and drag on the grid to paint floors, draw walls, or erase walls.
              </p>
            </section>

            {/* Room Prefabs */}
            <section className="flex flex-col gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <DoorClosed className="h-3.5 w-3.5" />
                Room prefabs
              </span>
              <div className="flex flex-col gap-1.5" data-testid="editor-prefab-list">
                {ROOM_PREFABS.map((p) => {
                  const active = tool === "place_prefab" && prefabId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-testid={`prefab-item-${p.id}`}
                      onClick={() =>
                        onSelectTool("place_prefab", null, undefined, undefined, {
                          prefabId: p.id,
                        })
                      }
                      className={`flex flex-col gap-1 rounded-[var(--radius-md)] border p-2.5 text-left transition ${
                        active
                          ? "border-accent bg-accent-soft/45 ring-1 ring-accent"
                          : "border-border bg-surface-subtle/40 hover:border-border-strong"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-fg">{p.name}</span>
                        <div className="flex items-center gap-1">
                          {p.isPrivate && <Badge tone="accent">Private</Badge>}
                          <span className="font-mono text-[10px] text-muted">
                            {p.widthTiles}×{p.heightTiles}
                          </span>
                        </div>
                      </div>
                      <span className="text-[10.5px] text-muted">{p.description}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        ) : panelTab === "history" ? (
          <div className="flex flex-col gap-3" data-testid="editor-history-list">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                Saved versions (last 10)
              </span>
              <Button
                size="sm"
                variant="secondary"
                data-testid="editor-reset-template"
                onClick={onResetToTemplate}
                className="h-7 px-2 text-[11px]"
              >
                Reset to template
              </Button>
            </div>
            {versions.length === 0 ? (
              <p className="rounded-[var(--radius-md)] border border-dashed border-border-strong p-4 text-center text-[11px] text-muted">
                No published versions yet. Click Publish to save your first snapshot.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {versions.map((v, idx) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-border bg-surface-subtle/60 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-medium text-fg">
                          {idx === 0 ? "Current live" : `Version ${versions.length - idx}`}
                        </span>
                        <span className="text-[10px] text-muted">
                          · {v.floorData.placedObjects.length} items
                        </span>
                      </div>
                      <div className="truncate text-[10px] text-muted">
                        {v.savedBy} ·{" "}
                        {new Date(v.savedAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      data-testid={`restore-version-${idx}`}
                      onClick={() => onRestoreVersion(v)}
                      className="h-7 px-2 text-[11px]"
                    >
                      Restore
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Select & Move + active placement options */}
            <div className="flex items-center gap-1.5">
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
              {tool === "place" && activeCatalogItem && activeCatalogItem.rotations.length > 1 && (
                <Button
                  size="sm"
                  variant="secondary"
                  data-testid="editor-place-rotate"
                  onClick={() => {
                    const rots = activeCatalogItem.rotations;
                    const idx = rots.indexOf(rotation);
                    const nextRot = rots[(idx + 1) % rots.length] ?? rots[0]!;
                    onSelectTool("place", activeCatalogItem.id, color, nextRot);
                  }}
                  className="h-8 gap-1 px-2.5 text-[11px]"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  {rotation}
                </Button>
              )}
            </div>

            {/* Selected object(s) inspector */}
            {selectedObjs.length > 0 && (
              <section
                data-testid="editor-selected-panel"
                aria-label="Selected items"
                className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-accent/40 bg-accent-soft/20 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-fg">
                    {singleItem ? singleItem.name : `${selectedObjs.length} items selected`}
                  </span>
                  {singleSelected && (
                    <span className="font-mono text-[10px] text-muted">
                      ({singleSelected.tx}, {singleSelected.ty})
                    </span>
                  )}
                </div>

                {singleSelected && singleItem && singleItem.colors.length > 1 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-muted">Colour</span>
                    <div className="flex items-center gap-1.5">
                      {singleItem.colors.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          aria-label={`Change colour to ${c.label}`}
                          data-testid={`selected-color-${c.id}`}
                          onClick={() => onChangeSelectedColor(c.id)}
                          className={`h-5 w-5 rounded-full border transition ${
                            singleSelected.color === c.id
                              ? "scale-110 border-fg ring-2 ring-accent"
                              : "border-border-strong"
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  {singleItem && singleItem.rotations.length > 1 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      data-testid="editor-rotate-selected"
                      onClick={onRotateSelected}
                      className="h-7 gap-1 text-[11px]"
                    >
                      <RotateCw className="h-3 w-3" />
                      Rotate (R)
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="editor-duplicate-selected"
                    onClick={onDuplicateSelected}
                    className="h-7 gap-1 text-[11px]"
                  >
                    <Copy className="h-3 w-3" />
                    Duplicate
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="editor-copy-selected"
                    onClick={onCopySelected}
                    className="h-7 gap-1 text-[11px]"
                  >
                    <Clipboard className="h-3 w-3" />
                    Copy
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    data-testid="editor-delete-selected"
                    onClick={onDeleteSelected}
                    className="h-7 gap-1 text-[11px]"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </Button>
                </div>
              </section>
            )}

            {/* Search + Category Pills */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search furniture, plants, rugs…"
                aria-label="Search catalog"
                data-testid="editor-catalog-search"
                className="w-full rounded-[var(--radius-sm)] border border-border-strong bg-bg py-1.5 pl-8 pr-2.5 text-xs text-fg placeholder:text-muted focus:border-accent focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {CATEGORY_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setCategory(t.id)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                    category === t.id
                      ? "bg-accent text-accent-fg"
                      : "bg-surface-2 text-fg-subtle hover:text-fg"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Catalog Grid */}
            <div className="grid grid-cols-2 gap-2" data-testid="editor-catalog-grid">
              {filteredItems.map((item) => {
                const isSelected = tool === "place" && catalogId === item.id;
                const activeCol =
                  isSelected && item.colors.some((c) => c.id === color)
                    ? color
                    : (item.colors[0]?.id ?? "default");
                const activeRot =
                  isSelected && item.rotations.includes(rotation)
                    ? rotation
                    : (item.rotations[0] ?? "down");
                return (
                  <div
                    key={item.id}
                    className={`flex flex-col justify-between gap-1.5 rounded-[var(--radius-md)] border p-2 transition ${
                      isSelected
                        ? "border-accent bg-accent-soft/40 ring-1 ring-accent"
                        : "border-border bg-surface-subtle/40 hover:border-border-strong"
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`catalog-item-${item.id}`}
                      onClick={() => onSelectTool("place", item.id, activeCol, activeRot)}
                      className="flex flex-col items-center gap-1.5 text-left focus-visible:outline-none"
                    >
                      <div className="flex h-12 w-full items-center justify-center rounded-[var(--radius-sm)] bg-surface p-1">
                        <CatalogThumbnail
                          catalogId={item.id}
                          rotation={activeRot}
                          color={activeCol}
                        />
                      </div>
                      <div className="w-full">
                        <div className="truncate text-[11px] font-semibold text-fg">
                          {item.name}
                        </div>
                        <div className="text-[10px] text-muted">
                          {item.widthTiles}×{item.heightTiles}
                          {item.rotations.length > 1 ? ` · ${item.rotations.length} rot` : ""}
                        </div>
                      </div>
                    </button>

                    {item.colors.length > 1 && (
                      <div className="flex items-center gap-1 border-t border-border pt-1.5">
                        {item.colors.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            aria-label={`${item.name} ${c.label}`}
                            title={c.label}
                            data-testid={isSelected ? `catalog-color-${c.id}` : undefined}
                            onClick={() => onSelectTool("place", item.id, c.id, activeRot)}
                            className={`h-4 w-4 rounded-full border transition ${
                              isSelected && color === c.id
                                ? "scale-110 border-fg ring-2 ring-accent"
                                : "border-border-strong hover:scale-105"
                            }`}
                            style={{ backgroundColor: c.hex }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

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
          disabled={!dirty || publishing || lockedByOther}
          title={lockedByOther ? `${editorLock?.holderName} is editing the floor` : undefined}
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
