"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  OFFICE_NAME_MAX_LENGTH,
  TEMPLATE_DEFINITIONS,
  generateInviteCode,
  officeNameSchema,
  slugifyTeamName,
  type TemplateId,
} from "@nearspace/shared";
import { createBrowserSupabase } from "@/lib/supabase/client";

export interface OwnerOfficeRow {
  id: string;
  name: string;
  invite_code: string;
  created_at: string;
  template_id?: TemplateId | null;
  max_people?: number | null;
}

interface DashboardClientProps {
  ownerId: string;
  ownerEmail: string;
  initialOffices: OwnerOfficeRow[];
}

const TEMPLATE_LIST: TemplateId[] = ["studio", "company", "campus"];

function TemplatePreviewSvg({ templateId }: { templateId: TemplateId }) {
  const tpl = TEMPLATE_DEFINITIONS[templateId];
  return (
    <svg
      viewBox="0 0 1536 1024"
      className="h-24 w-full rounded-lg border border-current/15 bg-[#efe7d8] dark:bg-zinc-900"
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
  const [newName, setNewName] = useState("");
  const [templateId, setTemplateId] = useState<TemplateId>("company");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    const res = await supabase
      .from("offices")
      .select("id, name, invite_code, created_at, template_id, max_people")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false });
    if (res.error?.code === "42703") {
      const legacy = await supabase
        .from("offices")
        .select("id, name, invite_code, created_at")
        .eq("owner_id", ownerId)
        .order("created_at", { ascending: false });
      if (legacy.error) setError(legacy.error.message);
      else if (legacy.data) setOffices(legacy.data as OwnerOfficeRow[]);
      return;
    }
    if (res.error) setError(res.error.message);
    else if (res.data) setOffices(res.data as OwnerOfficeRow[]);
  }, [ownerId]);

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
      // Fallback if v2 migration hasn't been executed yet.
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

    // Seed template's default teams when the teams table exists.
    if (createdId) {
      await supabase.from("teams").insert(
        tpl.defaultTeams.map((t) => ({
          office_id: createdId,
          name: t.name,
          slug: slugifyTeamName(t.name),
          color: t.color,
          is_closed: false,
          access_mode: "everyone",
        })),
      );
    }

    setBusyId(null);
    setNewName("");
    await refresh();
  }

  async function resetInvite(officeId: string) {
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    setBusyId(officeId);
    setError(null);
    const { error: err } = await supabase
      .from("offices")
      .update({ invite_code: generateInviteCode(10) })
      .eq("id", officeId)
      .eq("owner_id", ownerId);
    setBusyId(null);
    if (err) setError(err.message);
    else await refresh();
  }

  async function deleteOffice(officeId: string) {
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    setBusyId(officeId);
    setError(null);
    const { error: err } = await supabase
      .from("offices")
      .delete()
      .eq("id", officeId)
      .eq("owner_id", ownerId);
    setBusyId(null);
    if (err) setError(err.message);
    else await refresh();
  }

  async function copyLink(office: OwnerOfficeRow) {
    const url = `${window.location.origin}/o/${office.invite_code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(office.id);
      setTimeout(() => setCopiedId((cur) => (cur === office.id ? null : cur)), 2000);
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
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-8 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-current/15 pb-4">
        <div>
          <Link href="/" className="text-xs text-muted hover:underline">
            ← Nearspace
          </Link>
          <h1 className="mt-1 text-2xl font-semibold">Your offices</h1>
          <p className="text-xs text-muted">Signed in as {ownerEmail}</p>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="rounded-lg border border-current/25 px-3 py-1.5 text-xs hover:bg-current/5"
        >
          Sign out
        </button>
      </header>

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/50 bg-red-500/10 p-3 text-xs">
          {error}
        </p>
      )}

      <form
        onSubmit={createOffice}
        className="flex flex-col gap-4 rounded-2xl border border-current/15 p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Create a new office</h2>
            <p className="text-xs text-muted">
              Pick a floor template — you can rename, recolour, and assign teams live inside.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Office template">
          {TEMPLATE_LIST.map((id) => {
            const tpl = TEMPLATE_DEFINITIONS[id];
            const selected = templateId === id;
            return (
              <label
                key={id}
                className={`flex cursor-pointer flex-col gap-2 rounded-xl border p-3 transition ${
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
                  onChange={() => setTemplateId(id)}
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

        <div className="flex flex-wrap gap-3">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={OFFICE_NAME_MAX_LENGTH}
            placeholder="Office name (e.g. Acme HQ)"
            aria-label="New office name"
            className="min-w-60 flex-1 rounded-lg border border-current/30 bg-transparent px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busyId === "create" || newName.trim() === ""}
            className="rounded-lg bg-accent px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {busyId === "create" ? "Creating…" : "Create office"}
          </button>
        </div>
      </form>

      <section className="flex flex-col gap-3">
        {offices.length === 0 ? (
          <p className="rounded-lg border border-dashed border-current/25 p-6 text-center text-sm text-muted">
            No offices yet. Create one above to get a shareable invite link.
          </p>
        ) : (
          offices.map((o) => {
            const link = `/o/${o.invite_code}`;
            const busy = busyId === o.id;
            const tplId: TemplateId =
              o.template_id && o.template_id in TEMPLATE_DEFINITIONS ? o.template_id : "company";
            const tpl = TEMPLATE_DEFINITIONS[tplId];
            return (
              <div
                key={o.id}
                className="flex flex-col gap-3 rounded-xl border border-current/15 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="hidden w-24 shrink-0 sm:block">
                    <TemplatePreviewSvg templateId={tplId} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-medium">{o.name}</h2>
                      <span className="rounded bg-current/10 px-1.5 py-0.5 text-[10px]">
                        {tpl.name} · max {o.max_people ?? tpl.maxPeople}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted">{link}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Link
                    href={`/o/${o.invite_code}`}
                    className="rounded-lg bg-accent px-3 py-1.5 font-medium text-white"
                  >
                    Open
                  </Link>
                  <button
                    type="button"
                    onClick={() => void copyLink(o)}
                    className="rounded-lg border border-current/25 px-3 py-1.5 hover:bg-current/5"
                  >
                    {copiedId === o.id ? "Copied" : "Copy link"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void resetInvite(o.id)}
                    className="rounded-lg border border-current/25 px-3 py-1.5 hover:bg-current/5 disabled:opacity-50"
                  >
                    Reset link
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void deleteOffice(o.id)}
                    className="rounded-lg border border-red-500/40 px-3 py-1.5 text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>
    </main>
  );
}
