"use client";

import { useState } from "react";

export interface TooltipProps {
  content: string;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  children: React.ReactNode;
}

const SIDE_CLASSES: Record<NonNullable<TooltipProps["side"]>, string> = {
  top: "bottom-full left-1/2 mb-2 -translate-x-1/2",
  bottom: "top-full left-1/2 mt-2 -translate-x-1/2",
  left: "right-full top-1/2 mr-2 -translate-y-1/2",
  right: "left-full top-1/2 ml-2 -translate-y-1/2",
};

export function Tooltip({ content, shortcut, side = "top", children }: TooltipProps) {
  const [visible, setVisible] = useState(false);

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {children}
      {visible && (
        <span
          role="tooltip"
          className={`pointer-events-none absolute z-50 flex items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border border-border-strong bg-fg px-2.5 py-1 text-[11px] font-medium text-bg shadow-[var(--shadow-md)] ${SIDE_CLASSES[side]}`}
        >
          <span>{content}</span>
          {shortcut && (
            <kbd className="rounded bg-bg/20 px-1 py-0.5 font-mono text-[10px]">{shortcut}</kbd>
          )}
        </span>
      )}
    </span>
  );
}
