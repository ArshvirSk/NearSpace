"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface ContextMenuItem {
  id: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  onSelect?: () => void;
}

export interface MapContextMenuProps {
  screenX: number;
  screenY: number;
  title?: string;
  subtitle?: string;
  items: ContextMenuItem[];
  onClose: () => void;
}

/**
 * Custom accessible right-click context menu for the office map.
 * - Stays strictly within the viewport bounds
 * - Closes on Escape or outside click
 * - Full keyboard navigation (ArrowDown / ArrowUp / Enter / Escape)
 */
export function MapContextMenu({
  screenX,
  screenY,
  title,
  subtitle,
  items,
  onClose,
}: MapContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: screenX, top: screenY });
  const enabledIndices = items
    .map((item, idx) => (!item.disabled ? idx : -1))
    .filter((i) => i >= 0);
  const [activeIdx, setActiveIdx] = useState<number>(() => enabledIndices[0] ?? -1);

  // Clamp cleanly inside the viewport after measuring menu size
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 12;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setPos({
      left: Math.max(pad, Math.min(screenX, maxLeft)),
      top: Math.max(pad, Math.min(screenY, maxTop)),
    });
  }, [screenX, screenY, items.length]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (enabledIndices.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const curPos = enabledIndices.indexOf(activeIdx);
        const nextPos = curPos < 0 ? 0 : (curPos + 1) % enabledIndices.length;
        setActiveIdx(enabledIndices[nextPos]!);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const curPos = enabledIndices.indexOf(activeIdx);
        const nextPos =
          curPos < 0
            ? enabledIndices.length - 1
            : (curPos - 1 + enabledIndices.length) % enabledIndices.length;
        setActiveIdx(enabledIndices[nextPos]!);
      } else if (e.key === "Enter" || e.key === " ") {
        const chosen = items[activeIdx];
        if (chosen && !chosen.disabled && chosen.onSelect) {
          e.preventDefault();
          chosen.onSelect();
          onClose();
        }
      }
    };
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [activeIdx, enabledIndices, items, onClose]);

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={title ?? "Map actions"}
      data-testid="map-context-menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 min-w-[200px] max-w-[260px] rounded-xl border border-white/15 bg-zinc-900/95 p-1.5 text-xs text-white shadow-2xl backdrop-blur-md"
    >
      {title && (
        <div className="mb-1 border-b border-white/10 px-2.5 py-1.5">
          <div className="truncate font-semibold text-white">{title}</div>
          {subtitle && <div className="mt-0.5 text-[11px] text-white/65">{subtitle}</div>}
        </div>
      )}
      {items.map((item, idx) => {
        const isActive = idx === activeIdx && !item.disabled;
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            data-testid={`ctx-${item.id}`}
            onMouseEnter={() => {
              if (!item.disabled) setActiveIdx(idx);
            }}
            onClick={() => {
              if (item.disabled || !item.onSelect) return;
              item.onSelect();
              onClose();
            }}
            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition ${
              item.disabled
                ? "cursor-default text-white/45"
                : isActive
                  ? "bg-accent text-white"
                  : "text-white/90 hover:bg-white/12"
            }`}
          >
            <span className="truncate font-medium">{item.label}</span>
            {item.hint && <span className="shrink-0 text-[10px] opacity-70">{item.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}
