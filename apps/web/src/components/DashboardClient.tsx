"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  TEMPLATE_DEFINITIONS,
  generateInviteCode,
  type FloorTheme,
  type LayoutConfig,
  type TemplateId,
} from "@nearspace/shared";
import {
  Check,
  Copy,
  ExternalLink,
  MoreHorizontal,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { AccountMenu } from "@/components/AccountMenu";
import { getPublicEnv, realtimeHttpBaseUrl } from "@/lib/env";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { MapPreview } from "@/components/ui/MapPreview";
import { Badge, Button, Card, Dialog, Menu, ThemeToggle } from "@/components/ui";

export interface OwnerOfficeRow {
  id: string;
  name: string;
  invite_code: string;
  created_at: string;
  template_id?: TemplateId | null;
  floor_theme?: FloorTheme | null;
  layout_config?: LayoutConfig | null;
  max_people?: number | null;
  team_count?: number;
}

interface DashboardClientProps {
  ownerId: string;
  ownerEmail: string;
  initialOffices: OwnerOfficeRow[];
}

export function DashboardClient({ ownerId, ownerEmail, initialOffices }: DashboardClientProps) {
  const [offices, setOffices] = useState<OwnerOfficeRow[]>(initialOffices);
  const [onlineCounts, setOnlineCounts] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    kind: "reset" | "delete";
    office: OwnerOfficeRow;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const env = getPublicEnv();
    const httpBase = realtimeHttpBaseUrl(env.NEXT_PUBLIC_REALTIME_URL);
    const loadPresence = async () => {
      try {
        const res = await fetch(`${httpBase}/presence`);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { counts?: Record<string, number> };
        if (!cancelled && data.counts) setOnlineCounts(data.counts);
      } catch {
        // Realtime server may be offline locally; fail silently.
      }
    };
    void loadPresence();
    const t = setInterval(() => void loadPresence(), 15_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  const refresh = useCallback(async () => {
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    const res = await supabase
      .from("offices")
      .select(
        "id, name, invite_code, created_at, template_id, floor_theme, layout_config, max_people",
      )
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false });

    let rows: OwnerOfficeRow[] = [];
    if (res.error?.code === "42703") {
      const legacy = await supabase
        .from("offices")
        .select("id, name, invite_code, created_at")
        .eq("owner_id", ownerId)
        .order("created_at", { ascending: false });
      if (legacy.error) {
        setError(legacy.error.message);
        return;
      }
      rows = (legacy.data ?? []) as OwnerOfficeRow[];
    } else if (res.error) {
      setError(res.error.message);
      return;
    } else {
      rows = (res.data ?? []) as OwnerOfficeRow[];
    }

    const ids = rows.map((r) => r.id);
    const counts: Record<string, number> = {};
    if (ids.length > 0) {
      const { data: teamRows } = await supabase
        .from("teams")
        .select("office_id")
        .in("office_id", ids);
      for (const r of (teamRows ?? []) as { office_id: string }[]) {
        counts[r.office_id] = (counts[r.office_id] ?? 0) + 1;
      }
    }
    setOffices(rows.map((r) => ({ ...r, team_count: counts[r.id] ?? 0 })));
  }, [ownerId]);

  async function executeConfirm() {
    if (!confirmAction) return;
    const { kind, office } = confirmAction;
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    setBusyId(office.id);
    setConfirmAction(null);
    setError(null);
    const { error: err } =
      kind === "reset"
        ? await supabase
            .from("offices")
            .update({ invite_code: generateInviteCode(10) })
            .eq("id", office.id)
            .eq("owner_id", ownerId)
        : await supabase.from("offices").delete().eq("id", office.id).eq("owner_id", ownerId);
    setBusyId(null);
    if (err) setError(err.message);
    else await refresh();
  }

  async function copyLink(officeId: string, inviteCode: string) {
    const url = `${window.location.origin}/o/${inviteCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(officeId);
      setTimeout(() => setCopiedId((cur) => (cur === officeId ? null : cur)), 2000);
    } catch {
      setError("Could not copy automatically. Select and copy the link manually.");
    }
  }

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="relative z-30 border-b border-border bg-surface/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <Link
            href="/"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-accent text-xs font-bold text-accent-fg shadow-[var(--shadow-sm)]">
              N
            </span>
            <span>Nearspace</span>
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle compact />
            <AccountMenu initialEmail={ownerEmail} />
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Your offices</h1>
            <p className="mt-1 text-xs text-muted">
              Open an office, share its invite link, or create a new floorplan.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/o/demo"
              className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-md)] border border-border-strong bg-surface px-3.5 py-2 text-xs font-medium text-fg shadow-[var(--shadow-sm)] transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Play className="h-3.5 w-3.5" aria-hidden />
              Open public demo
            </Link>
            <Link
              href="/dashboard/new"
              data-testid="new-office-button"
              className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-accent px-4 py-2 text-xs font-medium text-accent-fg shadow-[var(--shadow-sm)] transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              New office
            </Link>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger"
          >
            {error}
          </p>
        )}

        {/* Offices Grid */}
        <section aria-label="Your office list" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {offices.length === 0 ? (
            <Card className="col-span-full flex flex-col items-center gap-3 border-dashed p-12 text-center">
              <p className="text-base font-semibold">No offices yet</p>
              <p className="max-w-sm text-xs text-muted">
                Create your first virtual office in 4 quick steps — choose a floorplan, add your
                teams, and share one link.
              </p>
              <Link
                href="/dashboard/new"
                className="mt-2 inline-flex items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-accent-fg shadow-sm hover:opacity-90"
              >
                + Create your first office
              </Link>
            </Card>
          ) : (
            offices.map((o) => {
              const link = `/o/${o.invite_code}`;
              const busy = busyId === o.id;
              const online = onlineCounts[o.id] ?? 0;
              const teamCount = o.team_count ?? 0;
              const tplId: TemplateId =
                o.template_id && o.template_id in TEMPLATE_DEFINITIONS ? o.template_id : "company";
              const tpl = TEMPLATE_DEFINITIONS[tplId];
              const floor: FloorTheme =
                o.floor_theme === "slate" || o.floor_theme === "studio" ? o.floor_theme : "warm";

              return (
                <Card
                  key={o.id}
                  className="relative flex flex-col justify-between gap-4 p-4 transition hover:border-border-strong"
                >
                  <div className="flex flex-col gap-3">
                    <MapPreview
                      templateId={tplId}
                      floorTheme={floor}
                      layoutConfig={o.layout_config ?? { slots: {} }}
                      className="h-36"
                    />
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-semibold">{o.name}</h2>
                        <p className="mt-0.5 truncate text-xs text-muted">{link}</p>
                      </div>
                      <Menu
                        align="right"
                        label={`Actions for ${o.name}`}
                        items={[
                          {
                            id: "reset",
                            label: "Reset invite link",
                            icon: <RotateCcw className="h-3.5 w-3.5" />,
                            disabled: busy,
                            onSelect: () => setConfirmAction({ kind: "reset", office: o }),
                          },
                          {
                            id: "delete",
                            label: "Delete office",
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            tone: "danger",
                            disabled: busy,
                            onSelect: () => setConfirmAction({ kind: "delete", office: o }),
                          },
                        ]}
                        trigger={
                          <button
                            type="button"
                            aria-label={`More actions for ${o.name}`}
                            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-border text-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        }
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={online > 0 ? "success" : "neutral"}>
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            online > 0 ? "bg-success" : "bg-muted"
                          }`}
                        />
                        {online} online
                      </Badge>
                      <Badge>
                        {teamCount} {teamCount === 1 ? "team" : "teams"}
                      </Badge>
                      <Badge>
                        {tpl.name} · max {o.max_people ?? tpl.maxPeople}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1 text-xs">
                    <Link
                      href={`/o/${o.invite_code}`}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-accent px-3 py-2 font-medium text-accent-fg shadow-[var(--shadow-sm)] transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                      Open
                    </Link>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => void copyLink(o.id, o.invite_code)}
                    >
                      {copiedId === o.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-success" aria-hidden />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden />
                          Copy link
                        </>
                      )}
                    </Button>
                  </div>
                </Card>
              );
            })
          )}
        </section>
      </main>

      <Dialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.kind === "reset"
            ? `Reset link for ${confirmAction.office.name}?`
            : `Delete ${confirmAction?.office.name ?? ""}?`
        }
        description={
          confirmAction?.kind === "reset"
            ? "The old invite URL will stop working immediately. Anyone already inside stays connected, and you can share the new link."
            : "This permanently removes the office, its teams, and its chat history. This cannot be undone."
        }
        onClose={() => setConfirmAction(null)}
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => setConfirmAction(null)}>
            Cancel
          </Button>
          <Button
            variant={confirmAction?.kind === "delete" ? "danger" : "primary"}
            size="sm"
            onClick={() => void executeConfirm()}
          >
            {confirmAction?.kind === "reset" ? "Reset link" : "Delete office"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
