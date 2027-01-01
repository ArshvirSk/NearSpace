"use client";

import { useState } from "react";
import Link from "next/link";
import {
  OFFICE_NAME_MAX_LENGTH,
  TEAM_NAME_MAX_LENGTH,
  TEMPLATE_DEFINITIONS,
  generateInviteCode,
  officeNameSchema,
  slugifyTeamName,
  type FloorTheme,
  type TemplateId,
} from "@nearspace/shared";
import { ArrowLeft, Check } from "lucide-react";
import { AccountMenu } from "@/components/AccountMenu";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { MapPreview } from "@/components/ui/MapPreview";
import { Badge, Button, Card, Input, ThemeToggle } from "@/components/ui";

const TEMPLATE_LIST: TemplateId[] = ["studio", "company", "campus"];
const FLOOR_THEME_LIST: FloorTheme[] = ["warm", "slate", "studio"];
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

interface DraftTeam {
  name: string;
  color: string;
}

interface CreateOfficeWizardProps {
  ownerId: string;
  ownerEmail?: string | null;
}

export function CreateOfficeWizard({ ownerId, ownerEmail = null }: CreateOfficeWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [name, setName] = useState("");
  const [floorTheme, setFloorTheme] = useState<FloorTheme>("warm");
  const [templateId, setTemplateId] = useState<TemplateId>("company");
  const [teams, setTeams] = useState<DraftTeam[]>(() =>
    TEMPLATE_DEFINITIONS.company.defaultTeams.map((t, i) => ({
      name: t.name,
      color: TEAM_PALETTE[i % TEAM_PALETTE.length]!,
    })),
  );
  const [teamDraft, setTeamDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    name: string;
    inviteCode: string;
    teams: { name: string; slug: string; color: string }[];
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  function selectTemplate(next: TemplateId) {
    setTemplateId(next);
    setTeams(
      TEMPLATE_DEFINITIONS[next].defaultTeams.map((t, i) => ({
        name: t.name,
        color: TEAM_PALETTE[i % TEAM_PALETTE.length]!,
      })),
    );
  }

  function addTeam() {
    const trimmed = teamDraft.trim().slice(0, TEAM_NAME_MAX_LENGTH);
    if (!trimmed) return;
    if (!teams.some((t) => t.name.toLowerCase() === trimmed.toLowerCase())) {
      setTeams((prev) => [
        ...prev,
        { name: trimmed, color: TEAM_PALETTE[prev.length % TEAM_PALETTE.length]! },
      ]);
    }
    setTeamDraft("");
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 2000);
    } catch {
      setError("Could not copy automatically. Select and copy the link manually.");
    }
  }

  async function finishCreate() {
    const parsed = officeNameSchema.safeParse(name);
    if (!parsed.success) {
      setError("Please enter an office name (1–80 characters).");
      setStep(1);
      return;
    }
    const supabase = createBrowserSupabase();
    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }
    setSubmitting(true);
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
        floor_theme: floorTheme,
        max_people: tpl.maxPeople,
      })
      .select("id")
      .single<{ id: string }>();

    if (v2Insert.error?.code === "42703") {
      const legacy = await supabase
        .from("offices")
        .insert({
          owner_id: ownerId,
          name: parsed.data,
          invite_code: inviteCode,
          is_demo: false,
        })
        .select("id")
        .single<{ id: string }>();
      if (legacy.error) {
        setSubmitting(false);
        setError(legacy.error.message);
        return;
      }
      createdId = legacy.data?.id ?? null;
    } else if (v2Insert.error) {
      setSubmitting(false);
      setError(v2Insert.error.message);
      return;
    } else {
      createdId = v2Insert.data?.id ?? null;
    }

    const createdTeams: { name: string; slug: string; color: string }[] = [];
    if (createdId && teams.length > 0) {
      const used = new Set<string>();
      const rows = teams.map((t) => {
        const base = slugifyTeamName(t.name);
        let slug = base;
        let n = 2;
        while (used.has(slug)) slug = `${base}-${n++}`;
        used.add(slug);
        createdTeams.push({ name: t.name, slug, color: t.color });
        return {
          office_id: createdId,
          name: t.name,
          slug,
          color: t.color,
          is_closed: false,
          access_mode: "everyone",
        };
      });
      await supabase.from("teams").insert(rows);
    }

    setSubmitting(false);
    setCreated({ name: parsed.data, inviteCode, teams: createdTeams });
    setStep(4);
  }

  const nameValid = officeNameSchema.safeParse(name).success;
  const steps = [
    { n: 1, label: "Name" },
    { n: 2, label: "Template" },
    { n: 3, label: "Teams" },
    { n: 4, label: "Invite" },
  ] as const;

  const previewTeams = teams.map((t, i) => ({
    id: `preview-${i}`,
    name: t.name,
    slug: slugifyTeamName(t.name),
    color: t.color,
    isClosed: false,
    accessMode: "everyone" as const,
  }));

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="relative z-30 border-b border-border bg-surface/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-6 py-3.5">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            Back to dashboard
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle compact />
            <AccountMenu initialEmail={ownerEmail} />
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-4xl flex-col gap-6 px-6 pb-16 pt-8">
        <div className="flex flex-col gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Create a new office</h1>
          {/* Stepper */}
          <ol className="flex flex-wrap items-center gap-2 text-xs" aria-label="Creation steps">
            {steps.map((s) => {
              const active = step === s.n;
              const done = step > s.n;
              return (
                <li
                  key={s.n}
                  aria-current={active ? "step" : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium ${
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : done
                        ? "border-success/30 bg-success-soft text-success"
                        : "border-border bg-surface text-muted"
                  }`}
                >
                  <span>{done ? <Check className="h-3 w-3" /> : s.n}</span>
                  <span>{s.label}</span>
                </li>
              );
            })}
          </ol>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger"
          >
            {error}
          </p>
        )}

        {/* Step 1: Name & Floor */}
        {step === 1 && (
          <Card className="flex flex-col gap-5 p-6">
            <div>
              <h2 className="text-base font-semibold">1. Name your office</h2>
              <p className="mt-1 text-xs text-muted">
                This appears at reception and on your team&apos;s invite screen.
              </p>
            </div>

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">Office name</span>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={OFFICE_NAME_MAX_LENGTH}
                placeholder="e.g. Acme Studio"
                autoFocus
              />
            </label>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Floor finish</span>
              <div className="grid gap-3 sm:grid-cols-3">
                {FLOOR_THEME_LIST.map((ft) => (
                  <button
                    key={ft}
                    type="button"
                    onClick={() => setFloorTheme(ft)}
                    className={`flex flex-col gap-2 rounded-xl border p-3 text-left transition ${
                      floorTheme === ft
                        ? "border-accent bg-accent-soft ring-2 ring-accent/30"
                        : "border-border bg-surface hover:border-border-strong"
                    }`}
                  >
                    <MapPreview templateId={templateId} floorTheme={ft} className="h-20" />
                    <span className="text-xs font-semibold capitalize">{ft}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-border pt-4">
              <Link
                href="/dashboard"
                className="text-xs font-medium text-muted hover:text-fg hover:underline"
              >
                Cancel
              </Link>
              <Button
                variant="primary"
                disabled={!nameValid}
                title={nameValid ? undefined : "Enter an office name first"}
                onClick={() => setStep(2)}
              >
                Next: Choose template →
              </Button>
            </div>
          </Card>
        )}

        {/* Step 2: Template */}
        {step === 2 && (
          <Card className="flex flex-col gap-5 p-6">
            <div>
              <h2 className="text-base font-semibold">2. Choose a floorplan template</h2>
              <p className="mt-1 text-xs text-muted">
                Every template has fixed slots you can rename, recolour, or lock anytime from Manage
                Office.
              </p>
            </div>

            <div
              className="grid gap-4 sm:grid-cols-3"
              role="radiogroup"
              aria-label="Office template"
            >
              {TEMPLATE_LIST.map((id) => {
                const tpl = TEMPLATE_DEFINITIONS[id];
                const selected = templateId === id;
                return (
                  <label
                    key={id}
                    className={`flex cursor-pointer flex-col gap-2.5 rounded-xl border p-3.5 transition ${
                      selected
                        ? "border-accent bg-accent-soft ring-2 ring-accent/30"
                        : "border-border bg-surface hover:border-border-strong"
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
                    <MapPreview templateId={id} floorTheme={floorTheme} className="h-28" />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{tpl.name}</span>
                      <Badge tone={selected ? "accent" : "neutral"}>Up to {tpl.maxPeople}</Badge>
                    </div>
                    <p className="text-xs text-muted">{tpl.summary}</p>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-border pt-4">
              <Button variant="secondary" onClick={() => setStep(1)}>
                ← Back
              </Button>
              <Button variant="primary" onClick={() => setStep(3)}>
                Next: Set up teams →
              </Button>
            </div>
          </Card>
        )}

        {/* Step 3: Teams */}
        {step === 3 && (
          <Card className="flex flex-col gap-5 p-6">
            <div>
              <h2 className="text-base font-semibold">3. Starter teams</h2>
              <p className="mt-1 text-xs text-muted">
                New members pick a team on first entry and spawn in that neighbourhood. You can edit
                teams later too.
              </p>
            </div>

            <MapPreview
              templateId={templateId}
              floorTheme={floorTheme}
              teams={previewTeams}
              className="h-44"
            />

            <div className="flex flex-wrap gap-2">
              {teams.map((t, idx) => (
                <span
                  key={`${t.name}-${idx}`}
                  className="inline-flex items-center gap-2 rounded-full border border-border-strong bg-surface-2 px-3 py-1 text-xs font-medium"
                >
                  <input
                    type="color"
                    aria-label={`Color for ${t.name}`}
                    value={t.color}
                    onChange={(e) =>
                      setTeams((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, color: e.target.value } : x)),
                      )
                    }
                    className="h-3.5 w-3.5 cursor-pointer rounded-full border-0 bg-transparent"
                  />
                  <span>{t.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${t.name}`}
                    onClick={() => setTeams((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-muted hover:text-fg"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Input
                value={teamDraft}
                onChange={(e) => setTeamDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTeam();
                  }
                }}
                maxLength={TEAM_NAME_MAX_LENGTH}
                placeholder="Add another team (e.g. Support)…"
                aria-label="Add starter team"
              />
              <Button
                variant="secondary"
                disabled={teamDraft.trim() === ""}
                title={teamDraft.trim() === "" ? "Type a team name first" : undefined}
                onClick={addTeam}
              >
                + Add
              </Button>
            </div>

            <div className="flex items-center justify-between border-t border-border pt-4">
              <Button variant="secondary" onClick={() => setStep(2)}>
                ← Back
              </Button>
              <Button variant="primary" disabled={submitting} onClick={() => void finishCreate()}>
                {submitting ? "Creating office…" : "Create office →"}
              </Button>
            </div>
          </Card>
        )}

        {/* Step 4: Invite & Enter */}
        {step === 4 && created && (
          <Card className="flex flex-col gap-5 p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Badge tone="success">Office ready</Badge>
                <h2 className="mt-2 text-xl font-semibold">{created.name} is live</h2>
                <p className="mt-1 text-xs text-muted">
                  Share this link with teammates — guests walk in without creating an account.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-2 p-3">
              <code className="flex-1 truncate text-xs font-medium">
                {typeof window !== "undefined"
                  ? `${window.location.origin}/o/${created.inviteCode}`
                  : `/o/${created.inviteCode}`}
              </code>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  void copyText("main", `${window.location.origin}/o/${created.inviteCode}`)
                }
              >
                {copiedKey === "main" ? "Copied!" : "Copy invite link"}
              </Button>
            </div>

            {created.teams.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-muted">
                  Optional team links (preselects the team on entry)
                </span>
                <div className="grid gap-2 sm:grid-cols-2">
                  {created.teams.map((t) => (
                    <div
                      key={t.slug}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-xs"
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: t.color }}
                        />
                        {t.name}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          void copyText(
                            t.slug,
                            `${window.location.origin}/o/${created.inviteCode}?team=${t.slug}`,
                          )
                        }
                      >
                        {copiedKey === t.slug ? "Copied!" : "Copy"}
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <Link
                href="/dashboard"
                className="text-xs font-medium text-muted hover:text-fg hover:underline"
              >
                Back to dashboard
              </Link>
              <Link
                href={`/o/${created.inviteCode}`}
                className="inline-flex items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-accent-fg shadow-sm hover:opacity-90"
              >
                Enter {created.name} →
              </Link>
            </div>
          </Card>
        )}
      </main>
    </div>
  );
}
