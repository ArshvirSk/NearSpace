import { existsSync } from "node:fs";
import { resolve } from "node:path";
import Link from "next/link";

export default function Home() {
  const hasDemoVideo = existsSync(resolve(process.cwd(), "public/demo.mp4"));

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-12 px-6 py-16">
      <header className="flex flex-col gap-5">
        <div className="flex items-center gap-2 text-xs font-medium text-muted">
          <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
          <span>Browser-based 2D virtual office</span>
        </div>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">Nearspace</h1>
        <p className="max-w-xl text-lg text-muted">
          Walk up to someone on a 2D office map to see and hear them — step into a private meeting
          room when you need a closed door.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Link
            href="/o/demo"
            className="rounded-xl bg-accent px-5 py-3 text-sm font-medium text-white shadow-sm hover:opacity-90"
          >
            Try the demo
          </Link>
          <Link
            href="/dashboard"
            className="rounded-xl border border-current/25 px-5 py-3 text-sm font-medium hover:bg-current/5"
          >
            Create office
          </Link>
        </div>
      </header>

      <section
        aria-label="Product preview"
        className="overflow-hidden rounded-2xl border border-current/15 bg-current/[0.03] shadow-sm"
      >
        {hasDemoVideo ? (
          <video
            src="/demo.mp4"
            controls
            muted
            playsInline
            loop
            className="aspect-video w-full bg-black object-cover"
          />
        ) : (
          <div className="grid gap-6 p-6 md:grid-cols-3 md:p-8">
            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-accent">
                Proximity audio &amp; video
              </div>
              <p className="text-sm text-muted">
                Walk within 160 px to connect, fade smoothly with distance, and drop beyond 200 px —
                up to 6 videos at once.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-accent">
                Server-enforced private rooms
              </div>
              <p className="text-sm text-muted">
                Two meeting rooms use separate LiveKit rooms with short-lived tokens so outsiders
                can never receive media.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-accent">
                Guest entry in seconds
              </div>
              <p className="text-sm text-muted">
                Share a link, guests pick a name and avatar with anonymous sign-in, check
                mic/camera, and walk right in.
              </p>
            </div>
          </div>
        )}
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-current/10 pt-6 text-xs text-muted">
        <span>Desktop Chrome, Edge, Firefox &amp; Safari · Built for teams of up to 15</span>
        <div className="flex items-center gap-4">
          <Link href="/signin" className="hover:underline">
            Owner sign in
          </Link>
          <Link href="/o/demo" className="hover:underline">
            Public demo
          </Link>
        </div>
      </footer>
    </main>
  );
}
