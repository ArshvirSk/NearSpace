"use client";

import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastTone = "info" | "success" | "warning" | "danger";

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone?: ToastTone;
}

const TONE_ICON: Record<ToastTone, React.ReactNode> = {
  info: <Info className="h-4 w-4 text-accent" aria-hidden />,
  success: <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />,
  warning: <AlertTriangle className="h-4 w-4 text-warning" aria-hidden />,
  danger: <XCircle className="h-4 w-4 text-danger" aria-hidden />,
};

export function ToastStack({
  toasts,
  onDismiss,
  position = "top-right",
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  position?: "top-right" | "bottom-center";
}) {
  if (toasts.length === 0) return null;
  const posClass =
    position === "bottom-center"
      ? "absolute bottom-20 left-1/2 -translate-x-1/2 items-center"
      : "fixed right-4 top-14 items-end";
  return (
    <div
      role="region"
      aria-label="Notifications"
      className={`pointer-events-none z-40 flex w-full max-w-xs flex-col gap-1.5 ${posClass}`}
    >
      {toasts.map((t) => {
        const tone = t.tone ?? "info";
        return (
          <div
            key={t.id}
            role="status"
            data-testid="toast"
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-border-strong bg-surface-elevated/95 px-3.5 py-2 text-fg shadow-[var(--shadow-md)] backdrop-blur-md"
          >
            <span className="shrink-0">{TONE_ICON[tone]}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium leading-snug">{t.title}</p>
              {t.description && <p className="truncate text-[11px] text-muted">{t.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
