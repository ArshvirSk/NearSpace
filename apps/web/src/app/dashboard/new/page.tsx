import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CreateOfficeWizard } from "@/components/CreateOfficeWizard";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "New Office · Nearspace" };
export const dynamic = "force-dynamic";

export default async function NewOfficePage() {
  const supabase = await createServerSupabase();
  if (!supabase) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
        <h1 className="text-2xl font-semibold">Create office unavailable</h1>
        <p className="text-sm text-muted">
          Configure Supabase in <code>apps/web/.env.local</code> to create offices.
        </p>
        <Link href="/dashboard" className="text-sm text-accent hover:underline">
          ← Back to dashboard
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

  return <CreateOfficeWizard ownerId={user.id} ownerEmail={user.email ?? null} />;
}
