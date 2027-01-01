"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, ChevronDown, Clock, LogOut, User } from "lucide-react";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { getRecentOffices, type RecentOffice } from "@/lib/recentOffices";
import { Badge, Button, Dialog, Menu, type MenuItem } from "./ui";

interface AccountMenuProps {
  /** Optional known owner email (avoids waiting for client auth check on server-rendered pages). */
  initialEmail?: string | null;
}

export function AccountMenu({ initialEmail = null }: AccountMenuProps) {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(initialEmail);
  const [checked, setChecked] = useState(Boolean(initialEmail));
  const [recents, setRecents] = useState<RecentOffice[]>([]);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = createBrowserSupabase();
    if (initialEmail || !supabase) {
      queueMicrotask(() => {
        if (cancelled) return;
        setRecents(getRecentOffices());
        setChecked(true);
      });
      return () => {
        cancelled = true;
      };
    }
    void supabase.auth.getUser().then(({ data }) => {
      if (cancelled) return;
      const user = data.user;
      if (user && !user.is_anonymous && user.email) {
        setEmail(user.email);
      } else {
        setEmail(null);
      }
      setRecents(getRecentOffices());
      setChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [initialEmail]);

  const items: MenuItem[] = useMemo(() => {
    const list: MenuItem[] = [
      {
        id: "profile",
        label: "Profile",
        icon: <User className="h-3.5 w-3.5" />,
        onSelect: () => setProfileOpen(true),
      },
      {
        id: "my-offices",
        label: "My offices",
        icon: <Building2 className="h-3.5 w-3.5" />,
        onSelect: () => router.push("/dashboard"),
      },
    ];

    if (recents.length > 0) {
      list.push({ kind: "separator", id: "sep-recents" });
      for (const office of recents.slice(0, 4)) {
        list.push({
          id: `recent-${office.inviteCode}`,
          label: office.name,
          icon: <Clock className="h-3.5 w-3.5" />,
          shortcut: "Recent",
          onSelect: () => router.push(`/o/${office.inviteCode}`),
        });
      }
    }

    list.push(
      { kind: "separator", id: "sep-signout" },
      {
        id: "sign-out",
        label: "Sign out",
        icon: <LogOut className="h-3.5 w-3.5" />,
        tone: "danger",
        onSelect: () => {
          const supabase = createBrowserSupabase();
          void (supabase ? supabase.auth.signOut() : Promise.resolve()).then(() => {
            setEmail(null);
            router.push("/");
            router.refresh();
          });
        },
      },
    );
    return list;
  }, [recents, router]);

  if (!email) {
    return (
      <div className="flex items-center gap-2">
        {checked && (
          <Link
            href="/signin"
            className="rounded-[var(--radius-md)] px-3 py-1.5 text-xs font-medium text-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Sign in
          </Link>
        )}
        <Link
          href="/dashboard"
          className="rounded-[var(--radius-md)] bg-accent px-3.5 py-1.5 text-xs font-medium text-accent-fg shadow-[var(--shadow-sm)] transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Dashboard
        </Link>
      </div>
    );
  }

  const initial = (email[0] ?? "U").toUpperCase();
  const shortName = email.split("@")[0] ?? email;

  return (
    <>
      <Menu
        align="right"
        label="Account menu"
        testId="account-menu"
        items={items}
        trigger={
          <button
            type="button"
            data-testid="account-menu-trigger"
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border-strong bg-surface py-1 pl-1.5 pr-2.5 text-xs font-medium text-fg shadow-[var(--shadow-sm)] transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-accent-fg">
              {initial}
            </span>
            <span className="max-w-32 truncate">{shortName}</span>
            <ChevronDown className="h-3.5 w-3.5 text-muted" />
          </button>
        }
      />

      <Dialog
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        title="Account profile"
        description="Signed-in workspace owner account"
      >
        <div className="flex flex-col gap-4 text-xs">
          <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-border bg-surface-2 p-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-fg">
              {initial}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-fg">{shortName}</div>
              <div className="truncate text-xs text-muted">{email}</div>
            </div>
            <Badge tone="success">Owner</Badge>
          </div>

          {recents.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                Recently visited
              </span>
              <div className="flex flex-col gap-1">
                {recents.slice(0, 4).map((r) => (
                  <Link
                    key={r.inviteCode}
                    href={`/o/${r.inviteCode}`}
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center justify-between rounded-[var(--radius-sm)] border border-border bg-surface px-3 py-2 text-xs font-medium text-fg transition hover:bg-surface-2"
                  >
                    <span className="truncate">{r.name}</span>
                    <span className="text-[11px] text-accent">Open →</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" size="sm" onClick={() => setProfileOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setProfileOpen(false);
                router.push("/dashboard");
              }}
            >
              My offices
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
