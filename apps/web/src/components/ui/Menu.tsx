"use client";

import { useEffect, useRef, useState } from "react";

export type MenuItem =
  | {
      kind?: "item";
      id: string;
      label: string;
      icon?: React.ReactNode;
      shortcut?: string;
      tone?: "default" | "danger";
      disabled?: boolean;
      onSelect: () => void;
    }
  | { kind: "separator"; id: string };

export interface MenuProps {
  trigger: React.ReactNode;
  items: MenuItem[];
  align?: "left" | "right";
  side?: "top" | "bottom";
  label?: string;
  testId?: string;
  className?: string;
}

export function Menu({
  trigger,
  items,
  align = "right",
  side = "bottom",
  label = "Menu",
  testId,
  className = "",
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`} data-testid={testId}>
      <div
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {trigger}
      </div>

      {open && (
        <div
          role="menu"
          aria-label={label}
          className={`absolute z-40 min-w-52 rounded-[var(--radius-md)] border border-border-strong bg-surface-elevated p-1 shadow-[var(--shadow-popover)] ${
            side === "top" ? "bottom-full mb-2" : "top-full mt-1.5"
          } ${align === "right" ? "right-0" : "left-0"}`}
        >
          {items.map((item) => {
            if (item.kind === "separator") {
              return <div key={item.id} role="separator" className="my-1 h-px bg-border" />;
            }
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  if (item.disabled) return;
                  item.onSelect();
                  setOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45 ${
                  item.tone === "danger"
                    ? "text-danger hover:bg-danger-soft"
                    : "text-fg hover:bg-surface-2"
                }`}
              >
                <span className="flex items-center gap-2">
                  {item.icon && (
                    <span className={item.tone === "danger" ? "text-danger" : "text-muted"}>
                      {item.icon}
                    </span>
                  )}
                  <span className="font-medium">{item.label}</span>
                </span>
                {item.shortcut && (
                  <kbd className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">
                    {item.shortcut}
                  </kbd>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
