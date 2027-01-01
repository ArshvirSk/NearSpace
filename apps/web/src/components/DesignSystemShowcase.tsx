"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Bell,
  Camera,
  ChevronDown,
  Compass,
  Copy,
  Headphones,
  Home,
  LayoutGrid,
  LogOut,
  Map,
  MessageSquare,
  Mic,
  MonitorUp,
  Pencil,
  Search,
  Settings,
  Smile,
  Sparkles,
  Trash2,
  User,
  Users,
  Volume2,
  ZoomIn,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Dialog,
  Input,
  Menu,
  Select,
  ThemeToggle,
  ToastStack,
  Toggle,
  Tooltip,
  type ToastItem,
  type ToastTone,
} from "@/components/ui";

const COLOR_TOKENS = [
  { name: "bg", varName: "--bg", desc: "Page canvas" },
  { name: "surface", varName: "--surface", desc: "Card / panel" },
  { name: "surface-2", varName: "--surface-2", desc: "Subtle fill" },
  { name: "fg", varName: "--fg", desc: "Primary text" },
  { name: "muted", varName: "--muted", desc: "Secondary text" },
  { name: "accent", varName: "--accent", desc: "Primary action" },
  { name: "success", varName: "--success", desc: "Live / online" },
  { name: "warning", varName: "--warning", desc: "Busy / caution" },
  { name: "danger", varName: "--danger", desc: "Destructive / leave" },
];

const ICON_SAMPLE = [
  { name: "Camera", Icon: Camera },
  { name: "Mic", Icon: Mic },
  { name: "Volume2", Icon: Volume2 },
  { name: "MonitorUp", Icon: MonitorUp },
  { name: "Smile", Icon: Smile },
  { name: "LayoutGrid", Icon: LayoutGrid },
  { name: "MessageSquare", Icon: MessageSquare },
  { name: "Users", Icon: Users },
  { name: "Map", Icon: Map },
  { name: "Home", Icon: Home },
  { name: "Compass", Icon: Compass },
  { name: "ZoomIn", Icon: ZoomIn },
  { name: "Pencil", Icon: Pencil },
  { name: "Settings", Icon: Settings },
  { name: "User", Icon: User },
  { name: "LogOut", Icon: LogOut },
];

export function DesignSystemShowcase() {
  const [cam, setCam] = useState("facetime");
  const [mic, setMic] = useState("usb-mic");
  const [speaker, setSpeaker] = useState("studio-headphones");
  const [spotlight, setSpotlight] = useState(true);
  const [sfx, setSfx] = useState(true);
  const [skipJoin, setSkipJoin] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  function pushToast(title: string, description: string, tone: ToastTone) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, description, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }

  return (
    <div className="min-h-screen bg-bg text-fg">
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] bg-accent text-sm font-bold text-accent-fg shadow-[var(--shadow-sm)]"
            >
              N
            </Link>
            <div>
              <h1 className="text-sm font-semibold tracking-tight">Nearspace Design System</h1>
              <p className="text-xs text-muted">
                v6 Tokens · Custom accessible controls · Lucide icons
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Badge tone="accent">Phase B Preview</Badge>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-8">
        {/* 1. Tokens: Colours, Typography, Radius & Shadows */}
        <section className="grid gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="text-sm font-semibold">Colour Tokens</h2>
            <p className="mt-0.5 text-xs text-muted">
              Semantic CSS variables adapting seamlessly across light &amp; dark themes.
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {COLOR_TOKENS.map((t) => (
                <div
                  key={t.name}
                  className="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-border p-2"
                >
                  <span
                    className="h-8 w-8 shrink-0 rounded-[var(--radius-sm)] border border-border-strong"
                    style={{ background: `var(${t.varName})` }}
                  />
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-medium">{t.name}</p>
                    <p className="truncate text-[11px] text-muted">{t.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="flex flex-col justify-between gap-4 p-5">
            <div>
              <h2 className="text-sm font-semibold">Typography, Radius &amp; Shadows</h2>
              <p className="mt-0.5 text-xs text-muted">
                Inter UI scale, 6px–18px radii, and soft elevation layers.
              </p>
              <div className="mt-4 space-y-2">
                <p className="text-2xl font-semibold tracking-tight">Heading / Display (24px)</p>
                <p className="text-base font-semibold">Section Heading (16px)</p>
                <p className="text-sm text-fg-subtle">
                  Body copy (14px) — readable, calm contrast for extended meetings and chat.
                </p>
                <p className="text-xs text-muted">
                  Caption / metadata (12px) · <span className="font-mono">monospace-id</span>
                </p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 pt-2">
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface-elevated p-3 text-center text-xs shadow-[var(--shadow-sm)]">
                sm · 6px
              </div>
              <div className="rounded-[var(--radius-md)] border border-border bg-surface-elevated p-3 text-center text-xs shadow-[var(--shadow-md)]">
                md · 10px
              </div>
              <div className="rounded-[var(--radius-xl)] border border-border bg-surface-elevated p-3 text-center text-xs shadow-[var(--shadow-popover)]">
                xl · popover
              </div>
            </div>
          </Card>
        </section>

        {/* 2. Buttons & Badges */}
        <section className="grid gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="text-sm font-semibold">Buttons</h2>
            <p className="mt-0.5 text-xs text-muted">
              Five variants, four sizes, keyboard focus rings, and loading states.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <Button variant="primary">Join office</Button>
              <Button variant="secondary">Invite people</Button>
              <Button variant="subtle">Subtle action</Button>
              <Button variant="ghost">Cancel</Button>
              <Button variant="danger">
                <LogOut className="h-3.5 w-3.5" aria-hidden />
                Leave
              </Button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <Button size="sm" variant="primary">
                Small
              </Button>
              <Button size="md" variant="secondary">
                Medium
              </Button>
              <Button size="lg" variant="primary">
                Large CTA
              </Button>
              <Button variant="primary" loading>
                Connecting
              </Button>
              <Button variant="secondary" disabled>
                Disabled
              </Button>
              <Tooltip content="Camera settings" shortcut="V">
                <Button size="icon" variant="secondary" aria-label="Camera settings">
                  <Camera className="h-4 w-4" aria-hidden />
                </Button>
              </Tooltip>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold">Badges &amp; Unified Icon Set (Lucide)</h2>
            <p className="mt-0.5 text-xs text-muted">
              One consistent stroke weight across media, navigation, and workspace controls.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Badge tone="neutral">Idle</Badge>
              <Badge tone="accent">Owner</Badge>
              <Badge tone="success">Online · 12</Badge>
              <Badge tone="warning">Busy</Badge>
              <Badge tone="danger">Mic blocked</Badge>
            </div>
            <div className="mt-4 grid grid-cols-8 gap-2">
              {ICON_SAMPLE.map(({ name, Icon }) => (
                <Tooltip key={name} content={name}>
                  <div className="flex h-9 w-full items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface-2/60 text-fg-subtle transition hover:border-border-strong hover:text-fg">
                    <Icon className="h-4 w-4" aria-hidden />
                  </div>
                </Tooltip>
              ))}
            </div>
          </Card>
        </section>

        {/* 3. Inputs, Custom Dropdowns (zero native <select>), and Toggles */}
        <section className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-4 p-5">
            <div>
              <h2 className="text-sm font-semibold">Inputs &amp; Custom Dropdowns</h2>
              <p className="mt-0.5 text-xs text-muted">
                Keyboard-navigable comboboxes (Arrow keys, Home/End, Enter, Escape) — zero native
                selects.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className="mb-1.5 block text-xs font-medium text-fg-subtle">
                  Display name
                </span>
                <Input defaultValue="Arsh" placeholder="Your name" />
              </div>
              <div>
                <span className="mb-1.5 block text-xs font-medium text-fg-subtle">Search</span>
                <Input
                  leftIcon={<Search className="h-4 w-4" aria-hidden />}
                  placeholder="Find people or channels..."
                />
              </div>
            </div>
            <Select
              label="Camera"
              value={cam}
              onChange={setCam}
              leftIcon={<Camera className="h-4 w-4" aria-hidden />}
              options={[
                { value: "facetime", label: "Built-in HD Camera", description: "1080p · Default" },
                { value: "brio", label: "Logitech Brio 4K", description: "USB-C" },
                { value: "off", label: "No camera", disabled: false },
              ]}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Microphone"
                value={mic}
                onChange={setMic}
                leftIcon={<Mic className="h-4 w-4" aria-hidden />}
                options={[
                  { value: "usb-mic", label: "USB Condenser Mic" },
                  { value: "airpods", label: "AirPods Pro" },
                ]}
              />
              <Select
                label="Speakers"
                value={speaker}
                onChange={setSpeaker}
                leftIcon={<Headphones className="h-4 w-4" aria-hidden />}
                options={[
                  { value: "studio-headphones", label: "Studio Headphones" },
                  { value: "mac-speakers", label: "System Speakers" },
                ]}
              />
            </div>
          </Card>

          <Card className="flex flex-col justify-between gap-5 p-5">
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold">
                  Toggles, Menus, Tooltips, Toasts &amp; Dialogs
                </h2>
                <p className="mt-0.5 text-xs text-muted">
                  Interactive controls ready for the join screen, sidebar, and dock.
                </p>
              </div>
              <div className="space-y-3 rounded-[var(--radius-md)] border border-border bg-surface-2/40 p-3.5">
                <Toggle
                  checked={spotlight}
                  onChange={setSpotlight}
                  label="Proximity spotlight"
                  description="Dim areas outside your hearing radius or closed room"
                />
                <Toggle
                  checked={sfx}
                  onChange={setSfx}
                  label="Ambient sound effects"
                  description="Footsteps, doors, coffee machine, and pet voices"
                />
                <Toggle
                  checked={skipJoin}
                  onChange={setSkipJoin}
                  label="Skip join screen next time"
                  description="Remember devices and enter straight into the office"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Menu
                label="Account menu"
                align="left"
                trigger={
                  <Button variant="secondary">
                    <User className="h-4 w-4" aria-hidden />
                    Account menu
                    <ChevronDown className="h-3.5 w-3.5 text-muted" aria-hidden />
                  </Button>
                }
                items={[
                  {
                    id: "profile",
                    label: "Profile & avatar",
                    icon: <User className="h-4 w-4" aria-hidden />,
                    shortcut: "P",
                    onSelect: () => pushToast("Profile opened", "Edit your name & avatar", "info"),
                  },
                  {
                    id: "copy",
                    label: "Copy invite link",
                    icon: <Copy className="h-4 w-4" aria-hidden />,
                    onSelect: () =>
                      pushToast("Invite link copied", "Share it with your team", "success"),
                  },
                  { kind: "separator", id: "sep-1" },
                  {
                    id: "delete",
                    label: "Sign out",
                    icon: <LogOut className="h-4 w-4" aria-hidden />,
                    tone: "danger",
                    onSelect: () => pushToast("Signed out", "Session ended cleanly", "warning"),
                  },
                ]}
              />

              <Button
                variant="subtle"
                onClick={() =>
                  pushToast("Using USB Condenser Mic", "Camera: Built-in HD Camera", "success")
                }
              >
                <Bell className="h-3.5 w-3.5" aria-hidden />
                Test toast
              </Button>

              <Button variant="primary" onClick={() => setDialogOpen(true)}>
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                Open dialog
              </Button>
            </div>
          </Card>
        </section>
      </main>

      <Dialog
        open={dialogOpen}
        title="Delete this office?"
        description="This permanently removes the office, invite link, and chat history. Members currently inside will be disconnected."
        onClose={() => setDialogOpen(false)}
      >
        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={() => setDialogOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setDialogOpen(false);
              pushToast("Office deleted", "Demo confirmation action completed", "danger");
            }}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
            Delete office
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
