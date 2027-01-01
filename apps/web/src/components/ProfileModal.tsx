"use client";

import { useState } from "react";
import {
  ASSETS,
  AVATAR_COUNT,
  AVATAR_FRAMES,
  MAX_NAME_LENGTH,
  type PublicTeamInfo,
} from "@nearspace/shared";
import { createBrowserSupabase } from "@/lib/supabase/client";

function AvatarSprite({ id, size = 40 }: { id: number; size?: number }) {
  const scale = size / 32;
  return (
    <span
      aria-hidden
      style={{
        display: "inline-block",
        width: size,
        height: size,
        backgroundImage: `url(${ASSETS.avatars})`,
        backgroundSize: `${AVATAR_COUNT * AVATAR_FRAMES * 32 * scale}px ${4 * 32 * scale}px`,
        backgroundPosition: `${-id * AVATAR_FRAMES * 32 * scale}px 0`,
        imageRendering: "pixelated",
      }}
    />
  );
}

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  name: string;
  avatarId: number;
  teamId: string | null;
  teams: PublicTeamInfo[];
  isAnonymous: boolean;
  isOwner: boolean;
  error: string | null;
  onSave: (next: {
    name: string;
    avatarId: number;
    teamId: string | null;
    teamInviteToken?: string;
  }) => void;
}

export function ProfileModal({
  open,
  onClose,
  name: initialName,
  avatarId: initialAvatarId,
  teamId: initialTeamId,
  teams,
  isAnonymous,
  isOwner,
  error,
  onSave,
}: ProfileModalProps) {
  const [name, setName] = useState(initialName);
  const [avatarId, setAvatarId] = useState(initialAvatarId);
  const [teamId, setTeamId] = useState<string>(initialTeamId ?? "");
  const [teamToken, setTeamToken] = useState("");
  const [linkEmail, setLinkEmail] = useState("");
  const [linkStatus, setLinkStatus] = useState<string | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);

  if (!open) return null;

  const selectedTeam = teams.find((t) => t.id === teamId);
  const needsToken =
    selectedTeam &&
    selectedTeam.accessMode === "team_only" &&
    !isOwner &&
    selectedTeam.id !== initialTeamId;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave({
      name: trimmed,
      avatarId,
      teamId: teamId || null,
      ...(teamToken.trim() ? { teamInviteToken: teamToken.trim() } : {}),
    });
  }

  async function linkEmailAccount(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    setLinkBusy(true);
    setLinkStatus(null);
    const { error: err } = await supabase.auth.updateUser({ email: linkEmail.trim() });
    setLinkBusy(false);
    if (err) {
      setLinkStatus(`Could not link email: ${err.message}`);
    } else {
      setLinkStatus(
        "Check your inbox to confirm linking your email. Your saved profile stays attached.",
      );
    }
  }

  async function linkGoogleAccount() {
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    setLinkBusy(true);
    setLinkStatus(null);
    const { error: err } = await supabase.auth.linkIdentity({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(window.location.pathname)}`,
      },
    });
    if (err) {
      setLinkBusy(false);
      setLinkStatus(`Could not link Google: ${err.message}`);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit profile and team"
      data-testid="profile-modal"
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-md flex-col gap-5 overflow-y-auto rounded-2xl border border-white/15 bg-zinc-900 p-5 text-white shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Edit profile &amp; team</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile dialog"
            className="rounded px-2 py-0.5 text-sm text-white/70 hover:bg-white/10 hover:text-white"
          >
            ×
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-amber-400/50 bg-amber-500/10 p-2.5 text-xs text-amber-200"
          >
            {error}
          </p>
        )}

        <form onSubmit={submit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-xs text-white/80">
            Display name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={MAX_NAME_LENGTH}
              required
              className="rounded-lg border border-white/25 bg-black/40 px-3 py-2 text-sm text-white"
            />
          </label>

          <fieldset className="flex flex-wrap gap-1.5">
            <legend className="mb-1 text-xs text-white/80">Avatar</legend>
            {Array.from({ length: AVATAR_COUNT }, (_, i) => (
              <label
                key={i}
                className={`cursor-pointer rounded-lg border p-1 ${
                  avatarId === i ? "border-accent ring-2 ring-accent" : "border-white/20"
                }`}
              >
                <input
                  type="radio"
                  name="modal-avatar"
                  className="sr-only"
                  checked={avatarId === i}
                  onChange={() => setAvatarId(i)}
                  aria-label={`Avatar ${i + 1}`}
                />
                <AvatarSprite id={i} size={36} />
              </label>
            ))}
          </fieldset>

          {teams.length > 0 && (
            <label className="flex flex-col gap-1 text-xs text-white/80">
              Team
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="rounded-lg border border-white/25 bg-zinc-800 px-3 py-2 text-sm text-white"
              >
                <option value="">No team</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.accessMode === "team_only" ? " (Invite only)" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}

          {needsToken && (
            <label className="flex flex-col gap-1 text-xs text-amber-200">
              Team invite token (required for invite-only teams)
              <input
                value={teamToken}
                onChange={(e) => setTeamToken(e.target.value)}
                placeholder="Paste secret team token"
                className="rounded-lg border border-amber-400/40 bg-black/40 px-3 py-2 text-sm text-white"
              />
            </label>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/20 px-3 py-2 text-xs hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={name.trim() === ""}
              className="rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
            >
              Save
            </button>
          </div>
        </form>

        {isAnonymous && (
          <section className="flex flex-col gap-2.5 border-t border-white/10 pt-4 text-xs">
            <h3 className="font-medium text-white/90">Save profile across devices</h3>
            <p className="text-white/60">
              Optional: link your guest session to an email or Google account so your name, avatar
              and team follow you across browsers without creating a duplicate.
            </p>
            {linkStatus && <p className="text-emerald-300">{linkStatus}</p>}
            <form onSubmit={(e) => void linkEmailAccount(e)} className="flex gap-2">
              <input
                type="email"
                required
                value={linkEmail}
                onChange={(e) => setLinkEmail(e.target.value)}
                placeholder="you@example.com"
                className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/40 px-2.5 py-1.5 text-xs text-white"
              />
              <button
                type="submit"
                disabled={linkBusy || linkEmail.trim() === ""}
                className="rounded-lg border border-white/25 px-3 py-1.5 hover:bg-white/10 disabled:opacity-40"
              >
                Link email
              </button>
            </form>
            <button
              type="button"
              disabled={linkBusy}
              onClick={() => void linkGoogleAccount()}
              className="rounded-lg border border-white/25 px-3 py-1.5 hover:bg-white/10 disabled:opacity-40"
            >
              Link Google account
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
