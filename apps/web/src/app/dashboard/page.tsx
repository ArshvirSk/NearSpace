import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DashboardClient, type OwnerOfficeRow } from "@/components/DashboardClient";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Nearspace · Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = await createServerSupabase();
  if (!supabase) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
        <h1 className="text-2xl font-semibold">Dashboard unavailable</h1>
        <p className="text-sm text-muted">
          Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{" "}
          to <code>apps/web/.env.local</code> to enable owner accounts and office management.
        </p>
        <Link href="/play" className="self-start rounded bg-accent px-4 py-2 text-sm text-white">
          Open local office
        </Link>
      </main>
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || user.is_anonymous) {
    redirect("/signin");
  }

  const v2Res = await supabase
    .from("offices")
    .select(
      "id, name, invite_code, created_at, template_id, floor_theme, layout_config, max_people",
    )
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false });

  let offices = (v2Res.data ?? []) as OwnerOfficeRow[];
  if (v2Res.error?.code === "42703") {
    const legacy = await supabase
      .from("offices")
      .select("id, name, invite_code, created_at")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: false });
    offices = (legacy.data ?? []) as OwnerOfficeRow[];
  }

  // Fetch team counts for all owned offices (graceful fallback if teams table doesn't exist yet).
  const officeIds = offices.map((o) => o.id);
  const teamCounts: Record<string, number> = {};
  if (officeIds.length > 0) {
    const { data: teamRows } = await supabase
      .from("teams")
      .select("office_id")
      .in("office_id", officeIds);
    for (const row of (teamRows ?? []) as { office_id: string }[]) {
      teamCounts[row.office_id] = (teamCounts[row.office_id] ?? 0) + 1;
    }
  }

  return (
    <DashboardClient
      ownerId={user.id}
      ownerEmail={user.email ?? "Owner"}
      initialOffices={offices.map((o) => ({
        ...o,
        team_count: teamCounts[o.id] ?? 0,
      }))}
    />
  );
}
