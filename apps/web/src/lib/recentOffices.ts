export interface RecentOffice {
  inviteCode: string;
  name: string;
  visitedAt: number;
}

const STORAGE_KEY = "nearspace:recentOffices";
const MAX_RECENT = 5;

export function getRecentOffices(): RecentOffice[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is RecentOffice =>
          Boolean(x) &&
          typeof x === "object" &&
          typeof (x as RecentOffice).inviteCode === "string" &&
          typeof (x as RecentOffice).name === "string" &&
          typeof (x as RecentOffice).visitedAt === "number",
      )
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function recordRecentOffice(inviteCode: string, name: string): void {
  if (typeof window === "undefined" || !inviteCode || !name) return;
  try {
    const current = getRecentOffices().filter((o) => o.inviteCode !== inviteCode);
    const next: RecentOffice[] = [{ inviteCode, name, visitedAt: Date.now() }, ...current].slice(
      0,
      MAX_RECENT,
    );
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}
