"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OFFICE_NAME_MAX_LENGTH, generateInviteCode, officeNameSchema } from "@nearspace/shared";
import { createBrowserSupabase } from "@/lib/supabase/client";

export interface OwnerOfficeRow {
  id: string;
  name: string;
  invite_code: string;
  created_at: string;
}

interface DashboardClientProps {
  ownerId: string;
  ownerEmail: string;
  initialOffices: OwnerOfficeRow[];
}

export function DashboardClient({ ownerId, ownerEmail, initialOffices }: DashboardClientProps) {
  const router = useRouter();
  const [offices, setOffices] = useState<OwnerOfficeRow[]>(initialOffices);
  const [newName, setNewName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    const { data, error: err } = await supabase
      .from("offices")
      .select("id, name, invite_code, created_at")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false });
    if (err) setError(err.message);
    else if (data) setOffices(data as OwnerOfficeRow[]);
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
    const { error: err } = await supabase.from("offices").insert({
      owner_id: ownerId,
      name: parsed.data,
      invite_code: generateInviteCode(10),
      is_demo: false,
    });
    setBusyId(null);
    if (err) {
      setError(err.message);
      return;
    }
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
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-8 p-6">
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

      <form onSubmit={createOffice} className="flex flex-wrap gap-3">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          maxLength={OFFICE_NAME_MAX_LENGTH}
          placeholder="New office name (e.g. Design team)"
          aria-label="New office name"
          className="min-w-60 flex-1 rounded-lg border border-current/30 bg-transparent px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={busyId === "create" || newName.trim() === ""}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busyId === "create" ? "Creating…" : "Create office"}
        </button>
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
            return (
              <div
                key={o.id}
                className="flex flex-col gap-3 rounded-xl border border-current/15 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <h2 className="font-medium">{o.name}</h2>
                  <p className="mt-0.5 truncate text-xs text-muted">{link}</p>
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
