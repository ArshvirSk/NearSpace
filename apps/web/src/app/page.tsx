import Link from "next/link";
import { HomeMotionPreview } from "@/components/HomeMotionPreview";
import { ThemeToggle } from "@/components/ui/ThemeProvider";
import { Badge, Card } from "@/components/ui/primitives";

export default function Home() {
  return (
    <div className="min-h-screen bg-bg text-fg">
      <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
        <Link href="/" className="flex items-center gap-2 text-sm font-semibold tracking-tight">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-xs font-bold text-accent-fg">
            N
          </span>
          <span>Nearspace</span>
        </Link>
        <div className="flex items-center gap-3">
          <ThemeToggle compact />
          <Link
            href="/signin"
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-muted hover:bg-surface-2 hover:text-fg"
          >
            Sign in
          </Link>
          <Link
            href="/dashboard"
            className="rounded-lg bg-accent px-3.5 py-1.5 text-xs font-medium text-accent-fg shadow-sm hover:opacity-90"
          >
            Dashboard
          </Link>
        </div>
      </nav>

      <main className="mx-auto flex max-w-6xl flex-col gap-12 px-6 pb-16 pt-6">
        {/* Hero: product in motion + clear actions */}
        <section className="grid items-center gap-8 lg:grid-cols-12">
          <div className="flex flex-col gap-5 lg:col-span-5">
            <Badge tone="success" className="self-start">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Browser-based 2D virtual office
            </Badge>
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
              Walk over to talk. Step inside for privacy.
            </h1>
            <p className="text-base leading-relaxed text-muted">
              One continuous office floor for your teams. Move within 160 px to hear and see
              teammates naturally, or close the door in a server-enforced meeting room.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/o/demo"
                className="inline-flex items-center justify-center rounded-xl bg-accent px-5 py-3 text-sm font-medium text-accent-fg shadow-sm transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Try the demo
              </Link>
              <Link
                href="/dashboard/new"
                className="inline-flex items-center justify-center rounded-xl border border-border-strong bg-surface px-5 py-3 text-sm font-medium text-fg transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Create office
              </Link>
            </div>
            <p className="text-xs text-muted">
              No account needed for guests · Instant anonymous entry · Up to 40 people per office
            </p>
          </div>

          <div className="lg:col-span-7">
            <HomeMotionPreview />
          </div>
        </section>

        {/* Accurate capabilities & limits */}
        <section aria-label="Core features" className="grid gap-4 md:grid-cols-3">
          <Card className="flex flex-col gap-2 p-5">
            <div className="text-xs font-semibold uppercase tracking-wide text-accent">
              Spatial audio &amp; video
            </div>
            <h2 className="text-base font-semibold">Natural proximity, up to 6 live videos</h2>
            <p className="text-sm text-muted">
              Connect automatically within 160 px, fade volume smoothly with distance, and drop
              cleanly beyond 200 px — keeping bandwidth light on any network.
            </p>
          </Card>

          <Card className="flex flex-col gap-2 p-5">
            <div className="text-xs font-semibold uppercase tracking-wide text-accent">
              Server-enforced privacy
            </div>
            <h2 className="text-base font-semibold">Closed rooms, Focus Zones &amp; Town Hall</h2>
            <p className="text-sm text-muted">
              Meeting rooms and closed team areas use isolated LiveKit rooms with short-lived
              tokens. Visitors can knock to ask someone inside to admit them.
            </p>
          </Card>

          <Card className="flex flex-col gap-2 p-5">
            <div className="text-xs font-semibold uppercase tracking-wide text-accent">
              Built for real teams
            </div>
            <h2 className="text-base font-semibold">Studio (10), Company (30) &amp; Campus (40)</h2>
            <p className="text-sm text-muted">
              Pick a floorplan template, organize departments with team invite links, and recover
              automatically from network drops under 30 seconds.
            </p>
          </Card>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-xs text-muted">
          <span>
            Desktop Chrome, Edge, Firefox &amp; Safari · Studio (10), Company (30), Campus (40) · 10
            min idle timeout
          </span>
          <div className="flex items-center gap-4">
            <Link href="/o/demo" className="hover:text-fg hover:underline">
              Public demo
            </Link>
            <Link href="/signin" className="hover:text-fg hover:underline">
              Owner sign in
            </Link>
            <Link href="/dashboard" className="hover:text-fg hover:underline">
              Dashboard
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
