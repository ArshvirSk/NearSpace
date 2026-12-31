"use client";

import Link from "next/link";

/** Shown on viewports narrower than 768 px, since v1 targets desktop browsers. */
export function SmallScreenGuard() {
  return (
    <div
      data-testid="small-screen-notice"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-bg p-6 text-center text-fg md:hidden"
    >
      <div className="rounded-full border border-current/20 px-3 py-1 text-xs text-muted">
        Desktop recommended
      </div>
      <h1 className="text-xl font-semibold">Open Nearspace on a laptop</h1>
      <p className="max-w-sm text-sm text-muted">
        Nearspace uses a 2D office map and keyboard controls, so phone screens are not supported in
        v1. Please open this link on a laptop or desktop browser.
      </p>
      <Link href="/" className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white">
        Back home
      </Link>
    </div>
  );
}
