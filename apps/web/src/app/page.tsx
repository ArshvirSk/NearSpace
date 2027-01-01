import Link from "next/link";
import { Play, Plus, Radio, ShieldCheck, Users } from "lucide-react";
import { AccountMenu } from "@/components/AccountMenu";
import { HomeMotionPreview } from "@/components/HomeMotionPreview";
import { Badge, Card, ThemeToggle } from "@/components/ui";

export default function Home() {
  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="relative z-30 border-b border-border bg-surface/80 backdrop-blur-md">
        <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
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
            <AccountMenu />
          </div>
        </nav>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-12 px-6 pb-16 pt-10">
        {/* Hero: product in motion + clear primary actions */}
        <section className="grid items-center gap-10 lg:grid-cols-12">
          <div className="flex flex-col gap-5 lg:col-span-5">
            <Badge tone="success" className="self-start">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              Browser-based 2D virtual office
            </Badge>
            <h1 className="text-4xl font-semibold tracking-tight text-fg sm:text-5xl">
              Walk over to talk. Step inside for privacy.
            </h1>
            <p className="text-base leading-relaxed text-muted">
              One continuous office floor for your teams. Move within 160 px to hear and see
              teammates naturally, or close the door in a server-enforced meeting room.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/o/demo"
                className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] bg-accent px-5 py-2.5 text-sm font-medium text-accent-fg shadow-[var(--shadow-sm)] transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Play className="h-4 w-4" aria-hidden />
                Try the demo
              </Link>
              <Link
                href="/dashboard/new"
                className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] border border-border-strong bg-surface px-5 py-2.5 text-sm font-medium text-fg shadow-[var(--shadow-sm)] transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Plus className="h-4 w-4" aria-hidden />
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
          <Card className="flex flex-col gap-2.5 p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-accent">
              <Radio className="h-4 w-4" aria-hidden />
              Spatial audio &amp; video
            </div>
            <h2 className="text-base font-semibold text-fg">
              Natural proximity, up to 6 live videos
            </h2>
            <p className="text-sm text-muted">
              Connect automatically within 160 px, fade volume smoothly with distance, and drop
              cleanly beyond 200 px — keeping bandwidth light on any network.
            </p>
          </Card>

          <Card className="flex flex-col gap-2.5 p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-accent">
              <ShieldCheck className="h-4 w-4" aria-hidden />
              Server-enforced privacy
            </div>
            <h2 className="text-base font-semibold text-fg">
              Closed rooms, Focus Zones &amp; Town Hall
            </h2>
            <p className="text-sm text-muted">
              Meeting rooms and closed team areas use isolated LiveKit rooms with short-lived
              tokens. Visitors can knock to ask someone inside to admit them.
            </p>
          </Card>

          <Card className="flex flex-col gap-2.5 p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-accent">
              <Users className="h-4 w-4" aria-hidden />
              Built for real teams
            </div>
            <h2 className="text-base font-semibold text-fg">
              Studio (10), Company (30) &amp; Campus (40)
            </h2>
            <p className="text-sm text-muted">
              Pick a floorplan template, organize departments with team invite links, and recover
              automatically from network drops under 30 seconds.
            </p>
          </Card>
        </section>
      </main>

      <footer className="border-t border-border bg-surface/50">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5 text-xs text-muted">
          <span>
            Desktop Chrome, Edge, Firefox &amp; Safari · Studio (10), Company (30), Campus (40) · 10
            min idle timeout
          </span>
          <div className="flex items-center gap-4">
            <Link href="/o/demo" className="transition hover:text-fg hover:underline">
              Public demo
            </Link>
            <Link href="/signin" className="transition hover:text-fg hover:underline">
              Owner sign in
            </Link>
            <Link href="/dashboard" className="transition hover:text-fg hover:underline">
              Dashboard
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
