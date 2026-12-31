"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  OFFICE_NAME_MAX_LENGTH,
  TEAM_NAME_MAX_LENGTH,
  TEMPLATE_DEFINITIONS,
  generateInviteCode,
  officeNameSchema,
  slugifyTeamName,
  type TemplateId,
} from "@nearspace/shared";
import { getPublicEnv, realtimeHttpBaseUrl } from "@/lib/env";
import { createBrowserSupabase } from "@/lib/supabase/client";

export interface OwnerOfficeRow {
  id: string;
  name: string;
  invite_code: string;
  created_at: string;
  template_id?: TemplateId | null;
  max_people?: number | null;
  team_count?: number;
}

interface DashboardClientProps {
  ownerId: string;
  ownerEmail: string;
  initialOffices: OwnerOfficeRow[];
}

const TEMPLATE_LIST: TemplateId[] = ["studio", "company", "campus"];
const TEAM_PALETTE = [
  "#2f6fed",
  "#c66527",
  "#3d5d82",
  "#409c62",
  "#947738",
  "#7c3aed",
  "#0ea5e9",
  "#ec4899",
];

function TemplatePreviewSvg({
  templateId,
  className = "h-24",
}: {
  templateId: TemplateId;
  className?: string;
}) {
  const tpl = TEMPLATE_DEFINITIONS[templateId];
  return (
    <svg
      viewBox="0 0 1536 1024"
      className={`${className} w-full rounded-lg border border-current/15 bg-[#efe7d8] dark:bg-zinc-900`}
      aria-hidden
    >
      {tpl.slots.map((s) => (
        <g key={s.id}>
          <rect
            x={s.x + 12}
            y={s.y + 12}
            width={Math.max(24, s.width - 24)}
            height={Math.max(24, s.height - 24)}
            rx={18}
            fill={s.defaultColor}
            fillOpacity={s.isClosedByDefault ? 0.32 : 0.22}
            stroke={s.defaultColor}
            strokeWidth={s.isClosedByDefault ? 10 : 6}
          />
          <text
            x={s.x + s.width / 2}
            y={s.y + s.height / 2 + 12}
            textAnchor="middle"
            fontSize="44"
            fontWeight="700"
            fill="currentColor"
            fillOpacity="0.82"
          >
            {s.defaultName.slice(0, 12)}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function DashboardClient({ ownerId, ownerEmail, initialOffices }: DashboardClientProps) {
  const router = useRouter();
  const [offices, setOffices] = useState<OwnerOfficeRow[]>(initialOffices);
  const [onlineCounts, setOnlineCounts] = useState<Record<string, number>>({});
  const [newName, setNewName] = useState("");
  const [templateId, setTemplateId] = useState<TemplateId>("company");
  const [starterTeams, setStarterTeams] = useState<string[]>(() =>
    TEMPLATE_DEFINITIONS.company.defaultTeams.map((t) => t.name),
  );
  const [teamDraft, setTeamDraft] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [menuOfficeId, setMenuOfficeId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    kind: "reset" | "delete";
    office: OwnerOfficeRow;
  } | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{ name: string; code: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Poll live online counts from the realtime server.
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
      .select("id, name, invite_code, created_at, template_id, max_people")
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

  function selectTemplate(next: TemplateId) {
    setTemplateId(next);
    setStarterTeams(TEMPLATE_DEFINITIONS[next].defaultTeams.map((t) => t.name));
  }

  function addStarterTeam() {
    const trimmed = teamDraft.trim().slice(0, TEAM_NAME_MAX_LENGTH);
    if (!trimmed) return;
    if (!starterTeams.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setStarterTeams((prev) => [...prev, trimmed]);
    }
    setTeamDraft("");
  }

  async function createOffice(e: React.FormEvent) {
    e.preventDefault();
    const parsed = officeNameSchema.safeParse(newName);
    if (!parsed.success) {
      setError("Please enter an office name (1–80 characters).");
      return;
    }
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    setBusyId("create");
    setError(null);
    const tpl = TEMPLATE_DEFINITIONS[templateId];
    const inviteCode = generateInviteCode(10);

    let createdId: string | null = null;
    const v2Insert = await supabase
      .from("offices")
      .insert({
        owner_id: ownerId,
        name: parsed.data,
        invite_code: inviteCode,
        is_demo: false,
        template_id: tpl.id,
        max_people: tpl.maxPeople,
      })
      .select("id")
      .single<{ id: string }>();

    if (v2Insert.error?.code === "42703") {
      const legacyInsert = await supabase
        .from("offices")
        .insert({
          owner_id: ownerId,
          name: parsed.data,
          invite_code: inviteCode,
          is_demo: false,
        })
        .select("id")
        .single<{ id: string }>();
      if (legacyInsert.error) {
        setBusyId(null);
        setError(legacyInsert.error.message);
        return;
      }
      createdId = legacyInsert.data?.id ?? null;
    } else if (v2Insert.error) {
      setBusyId(null);
      setError(v2Insert.error.message);
      return;
    } else {
      createdId = v2Insert.data?.id ?? null;
    }

    if (createdId && starterTeams.length > 0) {
      const used = new Set<string>();
      const rows = starterTeams.map((name, i) => {
        const base = slugifyTeamName(name);
        let slug = base;
        let n = 2;
        while (used.has(slug)) slug = `${base}-${n++}`;
        used.add(slug);
        return {
          office_id: createdId,
          name,
          slug,
          color: TEAM_PALETTE[i % TEAM_PALETTE.length]!,
          is_closed: false,
          access_mode: "everyone",
        };
      });
      await supabase.from("teams").insert(rows);
    }

    setBusyId(null);
    setNewName("");
    setCreatedBanner({ name: parsed.data, code: inviteCode });
    await refresh();
  }

  async function executeConfirm() {
    if (!confirmAction) return;
    const { kind, office } = confirmAction;
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    setBusyId(office.id);
    setConfirmAction(null);
    setMenuOfficeId(null);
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

  async function signOut() {
    const supabase = createBrowserSupabase();
    if (supabase) await supabase.auth.signOut();
    router.push("/");
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-8 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-current/15 pb-4">
        <div>
          <Link
            href="/"
            className="text-xs text-muted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            ← Nearspace
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Your offices</h1>
          <p className="text-xs text-muted">Signed in as {ownerEmail}</p>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="rounded-lg border border-current/25 px-3 py-1.5 text-xs font-medium hover:bg-current/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Sign out
        </button>
      </header>

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/50 bg-red-500/10 p-3 text-xs">
          {error}
        </p>
      )}

      {createdBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs"
        >
          <div>
            <span className="font-semibold">{createdBanner.name}</span> is ready! Share{" "}
            <code className="rounded bg-current/10 px-1.5 py-0.5">/o/{createdBanner.code}</code>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void copyLink("banner", createdBanner.code)}
              className="rounded-lg bg-accent px-3 py-1 font-medium text-white"
            >
              {copiedId === "banner" ? "Copied!" : "Copy invite link"}
            </button>
            <button
              type="button"
              onClick={() => setCreatedBanner(null)}
              aria-label="Dismiss"
              className="rounded px-2 py-1 text-muted hover:bg-current/10"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Create Office Card */}
      <form
        onSubmit={createOffice}
        className="flex flex-col gap-5 rounded-2xl border border-current/15 p-5 shadow-sm"
      >
        <div>
          <h2 className="text-base font-semibold">Create a new office</h2>
          <p className="text-xs text-muted">
            Name your space, choose a layout template, and customize starter teams.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Office template">
          {TEMPLATE_LIST.map((id) => {
            const tpl = TEMPLATE_DEFINITIONS[id];
            const selected = templateId === id;
            return (
              <label
                key={id}
                className={`flex cursor-pointer flex-col gap-2 rounded-xl border p-3 transition focus-within:ring-2 focus-within:ring-accent ${
                  selected
                    ? "border-accent bg-accent/5 ring-2 ring-accent/40"
                    : "border-current/15 hover:border-current/35"
                }`}
              >
                <input
                  type="radio"
                  name="template"
                  value={id}
                  checked={selected}
                  onChange={() => selectTemplate(id)}
                  className="sr-only"
                />
                <TemplatePreviewSvg templateId={id} />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{tpl.name}</span>
                  <span className="rounded bg-current/10 px-1.5 py-0.5 text-[10px]">
                    Up to {tpl.maxPeople}
                  </span>
                </div>
                <p className="text-[11px] text-muted">{tpl.summary}</p>
              </label>
            );
          })}
        </div>

        {/* Starter teams customization */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium">Starter teams ({starterTeams.length})</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {starterTeams.map((t, idx) => (
              <span
                key={t}
                className="inline-flex items-center gap-1.5 rounded-full border border-current/20 px-2.5 py-1 text-xs"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: TEAM_PALETTE[idx % TEAM_PALETTE.length] }}
                />
                {t}
                <button
                  type="button"
                  aria-label={`Remove ${t}`}
                  onClick={() => setStarterTeams((prev) => prev.filter((x) => x !== t))}
                  className="ml-0.5 text-muted hover:text-fg"
                >
                  ×
                </button>
              </span>
            ))}
            <div className="flex items-center gap-1">
              <input
                value={teamDraft}
                onChange={(e) => setTeamDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addStarterTeam();
                  }
                }}
                maxLength={TEAM_NAME_MAX_LENGTH}
                placeholder="Add team…"
                aria-label="Add starter team"
                className="w-28 rounded-full border border-current/25 bg-transparent px-2.5 py-1 text-xs focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={addStarterTeam}
                disabled={teamDraft.trim() === ""}
                className="rounded-full border border-current/25 px-2.5 py-1 text-xs hover:bg-current/5 disabled:opacity-40"
              >
                + Add
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={OFFICE_NAME_MAX_LENGTH}
            placeholder="Office name (e.g. Acme HQ)"
            aria-label="New office name"
            className="min-w-60 flex-1 rounded-lg border border-current/30 bg-transparent px-3 py-2 text-sm focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            disabled={busyId === "create" || newName.trim() === ""}
            className="rounded-lg bg-accent px-5 py-2 text-sm font-medium text-white hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
          >
            {busyId === "create" ? "Creating…" : "Create office"}
          </button>
        </div>
      </form>

      {/* Office Cards Grid */}
      <section aria-label="Your office list" className="grid gap-4 sm:grid-cols-2">
        {offices.length === 0 ? (
          <div className="col-span-full flex flex-col items-center gap-2 rounded-2xl border border-dashed border-current/25 p-10 text-center">
            <p className="text-sm font-medium">No offices yet</p>
            <p className="max-w-sm text-xs text-muted">
              Create your first virtual office above to get an invite link you can share with your
              team.
            </p>
          </div>
        ) : (
          offices.map((o) => {
            const link = `/o/${o.invite_code}`;
            const busy = busyId === o.id;
            const online = onlineCounts[o.id] ?? 0;
            const teamCount = o.team_count ?? 0;
            const tplId: TemplateId =
              o.template_id && o.template_id in TEMPLATE_DEFINITIONS ? o.template_id : "company";
            const tpl = TEMPLATE_DEFINITIONS[tplId];
            const menuOpen = menuOfficeId === o.id;

            return (
              <article
                key={o.id}
                className="relative flex flex-col justify-between gap-3 rounded-2xl border border-current/15 p-4 shadow-sm transition hover:border-current/30"
              >
                <div className="flex flex-col gap-3">
                  <TemplatePreviewSvg templateId={tplId} className="h-28" />
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold">{o.name}</h2>
                      <p className="mt-0.5 truncate text-xs text-muted">{link}</p>
                    </div>
                    <div className="relative">
                      <button
                        type="button"
                        aria-label={`More actions for ${o.name}`}
                        aria-expanded={menuOpen}
                        onClick={() => setMenuOfficeId(menuOpen ? null : o.id)}
                        className="rounded-lg border border-current/20 px-2 py-1 text-xs hover:bg-current/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        ⋯
                      </button>
                      {menuOpen && (
                        <div
                          role="menu"
                          className="absolute right-0 top-9 z-20 flex w-40 flex-col overflow-hidden rounded-xl border border-current/20 bg-bg p-1 text-xs shadow-xl"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            disabled={busy}
                            onClick={() => {
                              setMenuOfficeId(null);
                              setConfirmAction({ kind: "reset", office: o });
                            }}
                            className="rounded-lg px-3 py-2 text-left hover:bg-current/10 disabled:opacity-40"
                          >
                            Reset invite link
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={busy}
                            onClick={() => {
                              setMenuOfficeId(null);
                              setConfirmAction({ kind: "delete", office: o });
                            }}
                            className="rounded-lg px-3 py-2 text-left text-red-500 hover:bg-red-500/10 disabled:opacity-40"
                          >
                            Delete office
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-current/5 px-2.5 py-0.5">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          online > 0 ? "bg-emerald-500" : "bg-current/30"
                        }`}
                      />
                      {online} online
                    </span>
                    <span className="rounded-full bg-current/5 px-2.5 py-0.5">
                      {teamCount} {teamCount === 1 ? "team" : "teams"}
                    </span>
                    <span className="rounded-full bg-current/5 px-2.5 py-0.5">
                      {tpl.name} · max {o.max_people ?? tpl.maxPeople}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1 text-xs">
                  <Link
                    href={`/o/${o.invite_code}`}
                    className="flex-1 rounded-lg bg-accent px-3 py-2 text-center font-medium text-white hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    Open
                  </Link>
                  <button
                    type="button"
                    onClick={() => void copyLink(o.id, o.invite_code)}
                    className="rounded-lg border border-current/25 px-3 py-2 font-medium hover:bg-current/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {copiedId === o.id ? "Copied!" : "Copy link"}
                  </button>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Confirmation dialog for Reset Link / Delete */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm office action"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-current/20 bg-bg p-5 shadow-2xl">
            <h3 className="text-base font-semibold">
              {confirmAction.kind === "reset"
                ? `Reset link for ${confirmAction.office.name}?`
                : `Delete ${confirmAction.office.name}?`}
            </h3>
            <p className="text-xs text-muted">
              {confirmAction.kind === "reset"
                ? "The old invite URL will stop working immediately. Anyone already inside stays connected, and you can share the new link."
                : "This permanently removes the office, its teams, and its chat history. This cannot be undone."}
            </p>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-lg border border-current/25 px-3 py-1.5 hover:bg-current/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void executeConfirm()}
                className={`rounded-lg px-3 py-1.5 font-medium text-white ${
                  confirmAction.kind === "delete" ? "bg-red-600 hover:bg-red-500" : "bg-accent"
                }`}
              >
                {confirmAction.kind === "reset" ? "Reset link" : "Delete office"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
