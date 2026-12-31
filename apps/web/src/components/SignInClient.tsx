"use client";

import { useState } from "react";
import Link from "next/link";
import { createBrowserSupabase } from "@/lib/supabase/client";

export function SignInClient() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const supabaseConfigured = Boolean(createBrowserSupabase());

  async function signInWithEmail(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const redirectTo = `${window.location.origin}/auth/callback?next=/dashboard`;
    const { error: err } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectTo },
    });
    setBusy(false);
    if (err) setError(err.message);
    else setNotice("Check your email for a sign-in link.");
  }

  async function signInWithGoogle() {
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const redirectTo = `${window.location.origin}/auth/callback?next=/dashboard`;
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });
    if (err) {
      setBusy(false);
      setError(err.message);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <div>
        <Link href="/" className="text-xs text-muted hover:underline">
          ← Nearspace
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Owner sign in</h1>
        <p className="mt-1 text-sm text-muted">
          Create offices and manage invite links. Guests join from an invite link without an
          account.
        </p>
      </div>

      {!supabaseConfigured && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-xs"
        >
          Supabase public keys are not set yet. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to <code>apps/web/.env.local</code>, then
          restart the dev server.
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/50 bg-red-500/10 p-3 text-xs">
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-lg border border-emerald-500/50 bg-emerald-500/10 p-3 text-xs"
        >
          {notice}
        </p>
      )}

      <form onSubmit={signInWithEmail} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Email address
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            disabled={!supabaseConfigured || busy}
            className="rounded-lg border border-current/30 bg-transparent px-3 py-2 text-sm disabled:opacity-50"
          />
        </label>
        <button
          type="submit"
          disabled={!supabaseConfigured || busy || email.trim() === ""}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? "Sending…" : "Send sign-in link"}
        </button>
      </form>

      <div className="flex items-center gap-3 text-xs text-muted">
        <div className="h-px flex-1 bg-current/15" />
        or
        <div className="h-px flex-1 bg-current/15" />
      </div>

      <button
        type="button"
        onClick={() => void signInWithGoogle()}
        disabled={!supabaseConfigured || busy}
        className="rounded-lg border border-current/30 px-4 py-2 text-sm font-medium hover:bg-current/5 disabled:opacity-50"
      >
        Continue with Google
      </button>
    </main>
  );
}
