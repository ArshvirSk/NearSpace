import {
  TEMPLATE_MAX_PEOPLE,
  generateInviteCode,
  parseLayoutConfig,
  slugifyTeamName,
  type AccessMode,
  type ChatRecord,
  type FloorTheme,
  type LayoutConfig,
  type MemberProfile,
  type PublicTeamInfo,
  type TemplateId,
} from "@nearspace/shared";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface VerifiedUser {
  userId: string;
  isAnonymous: boolean;
}

export interface OfficeRecord {
  id: string;
  ownerId: string | null;
  name: string;
  inviteCode: string;
  isDemo: boolean;
  templateId: TemplateId;
  floorTheme: FloorTheme;
  maxPeople: number;
  layoutConfig?: LayoutConfig;
}

export interface CreateTeamInput {
  officeId: string;
  name: string;
  color: string;
  isClosed?: boolean;
  accessMode?: AccessMode;
}

export interface UpdateTeamInput {
  name?: string;
  color?: string;
  isClosed?: boolean;
  accessMode?: AccessMode;
}

export interface TeamRecord {
  id: string;
  officeId: string;
  name: string;
  slug: string;
  color: string;
  isClosed: boolean;
  accessMode: AccessMode;
  inviteToken: string | null;
}

export interface InsertMessageInput {
  officeId: string;
  areaId: string;
  userId: string;
  displayName: string;
  body: string;
}

export interface UpsertMemberInput {
  officeId: string;
  userId: string;
  displayName: string;
  avatarId: number;
  teamId: string | null;
  role: "owner" | "admin" | "member";
}

export function toPublicTeam(team: TeamRecord): PublicTeamInfo {
  return {
    id: team.id,
    name: team.name,
    slug: team.slug,
    color: team.color,
    isClosed: team.isClosed,
    accessMode: team.accessMode,
  };
}

/**
 * Server-side authorization check for joining or switching into a team.
 * A slug alone NEVER grants access to a `team_only` team.
 */
export function canJoinTeam(
  team: TeamRecord,
  ctx: {
    isOwner: boolean;
    currentMemberTeamId: string | null;
    suppliedToken?: string;
  },
): boolean {
  if (team.accessMode === "everyone") return true;
  if (ctx.isOwner) return true;
  if (ctx.currentMemberTeamId && ctx.currentMemberTeamId === team.id) return true;
  if (team.inviteToken && ctx.suppliedToken && ctx.suppliedToken === team.inviteToken) return true;
  return false;
}

export interface DataStore {
  /** True when backed by Supabase (strict auth, persistence and blocking enforced). */
  isConfigured(): boolean;
  verifyUser(accessToken: string): Promise<VerifiedUser | null>;
  findOfficeByInviteCode(inviteCode: string): Promise<OfficeRecord | null>;
  getOfficeById(officeId: string): Promise<OfficeRecord | null>;
  listTeams(officeId: string): Promise<TeamRecord[]>;
  createTeam(input: CreateTeamInput): Promise<TeamRecord>;
  updateTeam(officeId: string, teamId: string, patch: UpdateTeamInput): Promise<TeamRecord | null>;
  deleteTeam(officeId: string, teamId: string): Promise<boolean>;
  updateOfficeLayout(officeId: string, layoutConfig: LayoutConfig): Promise<void>;
  getMember(officeId: string, userId: string): Promise<MemberProfile | null>;
  upsertMember(input: UpsertMemberInput): Promise<MemberProfile>;
  isBlocked(officeId: string, userId: string): Promise<boolean>;
  blockUser(officeId: string, userId: string): Promise<void>;
  listMessages(officeId: string, areaId: string, limit: number): Promise<ChatRecord[]>;
  insertMessage(input: InsertMessageInput): Promise<ChatRecord>;
  clearMessagesOlderThan(officeId: string, cutoffIso: string): Promise<number>;
}

export interface SupabaseConfig {
  url: string;
  serviceRoleKey: string;
}

interface OfficeRow {
  id: string;
  owner_id: string | null;
  name: string;
  invite_code: string;
  is_demo: boolean;
  template_id?: string | null;
  floor_theme?: string | null;
  max_people?: number | null;
  layout_config?: unknown;
}

interface TeamRow {
  id: string;
  office_id: string;
  name: string;
  slug: string;
  color: string;
  is_closed: boolean;
  access_mode: AccessMode;
  invite_token: string | null;
}

interface MemberRow {
  office_id: string;
  user_id: string;
  display_name: string;
  avatar_id: number;
  team_id: string | null;
  role: "owner" | "admin" | "member";
  last_seen: string;
}

interface MessageRow {
  id: string;
  office_id: string;
  area_id: string;
  user_id: string;
  display_name: string;
  body: string;
  created_at: string;
}

const VALID_TEMPLATES = new Set<TemplateId>(["studio", "company", "campus"]);
const VALID_THEMES = new Set<FloorTheme>(["warm", "slate", "studio"]);

const mapOffice = (row: OfficeRow): OfficeRecord => {
  const templateId =
    row.template_id && VALID_TEMPLATES.has(row.template_id as TemplateId)
      ? (row.template_id as TemplateId)
      : "company";
  const floorTheme =
    row.floor_theme && VALID_THEMES.has(row.floor_theme as FloorTheme)
      ? (row.floor_theme as FloorTheme)
      : "warm";
  const maxPeople =
    typeof row.max_people === "number" && row.max_people >= 1 && row.max_people <= 40
      ? row.max_people
      : TEMPLATE_MAX_PEOPLE[templateId];
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    inviteCode: row.invite_code,
    isDemo: row.is_demo,
    templateId,
    floorTheme,
    maxPeople,
    layoutConfig: parseLayoutConfig(row.layout_config),
  };
};

const mapTeam = (row: TeamRow): TeamRecord => ({
  id: row.id,
  officeId: row.office_id,
  name: row.name,
  slug: row.slug,
  color: row.color,
  isClosed: row.is_closed,
  accessMode: row.access_mode,
  inviteToken: row.invite_token,
});

const mapMember = (row: MemberRow): MemberProfile => ({
  officeId: row.office_id,
  userId: row.user_id,
  displayName: row.display_name,
  avatarId: row.avatar_id,
  teamId: row.team_id,
  role: row.role,
  lastSeen: row.last_seen,
});

const mapMessage = (row: MessageRow): ChatRecord => ({
  id: row.id,
  officeId: row.office_id,
  areaId: row.area_id,
  userId: row.user_id,
  displayName: row.display_name,
  body: row.body,
  createdAt: row.created_at,
});

const OFFICE_SELECT =
  "id, owner_id, name, invite_code, is_demo, template_id, floor_theme, max_people, layout_config";
const OFFICE_SELECT_V1 = "id, owner_id, name, invite_code, is_demo";

/** Supabase-backed store using the service role key (server only, bypasses RLS intentionally). */
export class SupabaseDataStore implements DataStore {
  private readonly client: SupabaseClient | null;

  constructor(config: SupabaseConfig | null) {
    this.client = config
      ? createClient(config.url, config.serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  async verifyUser(accessToken: string): Promise<VerifiedUser | null> {
    if (!this.client) return null;
    const { data, error } = await this.client.auth.getUser(accessToken);
    if (error || !data.user) return null;
    return {
      userId: data.user.id,
      isAnonymous: Boolean(data.user.is_anonymous),
    };
  }

  async findOfficeByInviteCode(inviteCode: string): Promise<OfficeRecord | null> {
    if (!this.client) return null;
    const res = await this.client
      .from("offices")
      .select(OFFICE_SELECT)
      .eq("invite_code", inviteCode)
      .maybeSingle<OfficeRow>();
    // Backwards-compatible fallback before the v2 migration is applied.
    if (res.error?.code === "42703") {
      const legacy = await this.client
        .from("offices")
        .select(OFFICE_SELECT_V1)
        .eq("invite_code", inviteCode)
        .maybeSingle<OfficeRow>();
      if (legacy.error) {
        console.log(`db error op=findOfficeByInviteCode code=${legacy.error.code}`);
        return null;
      }
      return legacy.data ? mapOffice(legacy.data) : null;
    }
    if (res.error) {
      console.log(`db error op=findOfficeByInviteCode code=${res.error.code}`);
      return null;
    }
    return res.data ? mapOffice(res.data) : null;
  }

  async getOfficeById(officeId: string): Promise<OfficeRecord | null> {
    if (!this.client) return null;
    const res = await this.client
      .from("offices")
      .select(OFFICE_SELECT)
      .eq("id", officeId)
      .maybeSingle<OfficeRow>();
    if (res.error?.code === "42703") {
      const legacy = await this.client
        .from("offices")
        .select(OFFICE_SELECT_V1)
        .eq("id", officeId)
        .maybeSingle<OfficeRow>();
      if (legacy.error) {
        console.log(`db error op=getOfficeById code=${legacy.error.code}`);
        return null;
      }
      return legacy.data ? mapOffice(legacy.data) : null;
    }
    if (res.error) {
      console.log(`db error op=getOfficeById code=${res.error.code}`);
      return null;
    }
    return res.data ? mapOffice(res.data) : null;
  }

  async listTeams(officeId: string): Promise<TeamRecord[]> {
    if (!this.client) return [];
    const { data, error } = await this.client
      .from("teams")
      .select("id, office_id, name, slug, color, is_closed, access_mode, invite_token")
      .eq("office_id", officeId)
      .order("created_at", { ascending: true })
      .returns<TeamRow[]>();
    if (error) {
      // 42P01 = undefined_table (if v2 migration hasn't been applied yet).
      if (error.code !== "42P01") {
        console.log(`db error op=listTeams code=${error.code}`);
      }
      return [];
    }
    return (data ?? []).map(mapTeam);
  }

  async createTeam(input: CreateTeamInput): Promise<TeamRecord> {
    if (!this.client) throw new Error("Supabase not configured");
    const existing = await this.listTeams(input.officeId);
    const usedSlugs = new Set(existing.map((t) => t.slug));
    const baseSlug = slugifyTeamName(input.name);
    let slug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }
    const accessMode: AccessMode = input.accessMode ?? "everyone";
    const inviteToken = accessMode === "team_only" ? generateInviteCode(20) : null;
    const { data, error } = await this.client
      .from("teams")
      .insert({
        office_id: input.officeId,
        name: input.name,
        slug,
        color: input.color,
        is_closed: Boolean(input.isClosed),
        access_mode: accessMode,
        invite_token: inviteToken,
      })
      .select("id, office_id, name, slug, color, is_closed, access_mode, invite_token")
      .single<TeamRow>();
    if (error || !data) {
      if (error) console.log(`db error op=createTeam code=${error.code}`);
      throw new Error("team_create_failed");
    }
    return mapTeam(data);
  }

  async updateTeam(
    officeId: string,
    teamId: string,
    patch: UpdateTeamInput,
  ): Promise<TeamRecord | null> {
    if (!this.client) return null;
    const updates: Record<string, unknown> = {};
    if (patch.name !== undefined) updates.name = patch.name;
    if (patch.color !== undefined) updates.color = patch.color;
    if (patch.isClosed !== undefined) updates.is_closed = patch.isClosed;
    if (patch.accessMode !== undefined) {
      updates.access_mode = patch.accessMode;
      // Ensure a secret invite token exists when switching to team_only; clear if open.
      if (patch.accessMode === "everyone") {
        updates.invite_token = null;
      } else {
        const current = (await this.listTeams(officeId)).find((t) => t.id === teamId);
        if (!current?.inviteToken) updates.invite_token = generateInviteCode(20);
      }
    }
    const { data, error } = await this.client
      .from("teams")
      .update(updates)
      .eq("office_id", officeId)
      .eq("id", teamId)
      .select("id, office_id, name, slug, color, is_closed, access_mode, invite_token")
      .maybeSingle<TeamRow>();
    if (error) {
      console.log(`db error op=updateTeam code=${error.code}`);
      return null;
    }
    return data ? mapTeam(data) : null;
  }

  async deleteTeam(officeId: string, teamId: string): Promise<boolean> {
    if (!this.client) return false;
    const { error } = await this.client
      .from("teams")
      .delete()
      .eq("office_id", officeId)
      .eq("id", teamId);
    if (error) {
      console.log(`db error op=deleteTeam code=${error.code}`);
      return false;
    }
    return true;
  }

  async updateOfficeLayout(officeId: string, layoutConfig: LayoutConfig): Promise<void> {
    if (!this.client) return;
    const { error } = await this.client
      .from("offices")
      .update({ layout_config: layoutConfig })
      .eq("id", officeId);
    if (error && error.code !== "42703") {
      console.log(`db error op=updateOfficeLayout code=${error.code}`);
    }
  }

  async getMember(officeId: string, userId: string): Promise<MemberProfile | null> {
    if (!this.client) return null;
    const { data, error } = await this.client
      .from("office_members")
      .select("office_id, user_id, display_name, avatar_id, team_id, role, last_seen")
      .eq("office_id", officeId)
      .eq("user_id", userId)
      .maybeSingle<MemberRow>();
    if (error) {
      if (error.code !== "42P01") {
        console.log(`db error op=getMember code=${error.code}`);
      }
      return null;
    }
    return data ? mapMember(data) : null;
  }

  async upsertMember(input: UpsertMemberInput): Promise<MemberProfile> {
    const now = new Date().toISOString();
    if (!this.client) {
      return {
        officeId: input.officeId,
        userId: input.userId,
        displayName: input.displayName,
        avatarId: input.avatarId,
        teamId: input.teamId,
        role: input.role,
        lastSeen: now,
      };
    }
    const { data, error } = await this.client
      .from("office_members")
      .upsert(
        {
          office_id: input.officeId,
          user_id: input.userId,
          display_name: input.displayName,
          avatar_id: input.avatarId,
          team_id: input.teamId,
          role: input.role,
          last_seen: now,
        },
        { onConflict: "office_id,user_id" },
      )
      .select("office_id, user_id, display_name, avatar_id, team_id, role, last_seen")
      .single<MemberRow>();
    if (error || !data) {
      if (error && error.code !== "42P01") {
        console.log(`db error op=upsertMember code=${error.code}`);
      }
      return {
        officeId: input.officeId,
        userId: input.userId,
        displayName: input.displayName,
        avatarId: input.avatarId,
        teamId: input.teamId,
        role: input.role,
        lastSeen: now,
      };
    }
    return mapMember(data);
  }

  async isBlocked(officeId: string, userId: string): Promise<boolean> {
    if (!this.client) return false;
    const { data, error } = await this.client
      .from("blocked_users")
      .select("user_id")
      .eq("office_id", officeId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) {
      console.log(`db error op=isBlocked code=${error.code}`);
      return false;
    }
    return data !== null;
  }

  async blockUser(officeId: string, userId: string): Promise<void> {
    if (!this.client) return;
    const { error } = await this.client
      .from("blocked_users")
      .upsert({ office_id: officeId, user_id: userId }, { onConflict: "office_id,user_id" });
    if (error) {
      console.log(`db error op=blockUser code=${error.code}`);
    }
  }

  async listMessages(officeId: string, areaId: string, limit: number): Promise<ChatRecord[]> {
    if (!this.client) return [];
    const { data, error } = await this.client
      .from("messages")
      .select("id, office_id, area_id, user_id, display_name, body, created_at")
      .eq("office_id", officeId)
      .eq("area_id", areaId)
      .order("created_at", { ascending: false })
      .limit(limit)
      .returns<MessageRow[]>();
    if (error) {
      console.log(`db error op=listMessages code=${error.code}`);
      return [];
    }
    return (data ?? []).map(mapMessage).reverse();
  }

  async insertMessage(input: InsertMessageInput): Promise<ChatRecord> {
    if (!this.client) throw new Error("Supabase not configured");
    const { data, error } = await this.client
      .from("messages")
      .insert({
        office_id: input.officeId,
        area_id: input.areaId,
        user_id: input.userId,
        display_name: input.displayName,
        body: input.body,
      })
      .select("id, office_id, area_id, user_id, display_name, body, created_at")
      .single<MessageRow>();
    if (error || !data) {
      if (error) console.log(`db error op=insertMessage code=${error.code}`);
      throw new Error("message_insert_failed");
    }
    return mapMessage(data);
  }

  async clearMessagesOlderThan(officeId: string, cutoffIso: string): Promise<number> {
    if (!this.client) return 0;
    const { data, error } = await this.client
      .from("messages")
      .delete()
      .eq("office_id", officeId)
      .lt("created_at", cutoffIso)
      .select("id");
    if (error) {
      console.log(`db error op=clearMessagesOlderThan code=${error.code}`);
      return 0;
    }
    return data?.length ?? 0;
  }
}

/** Simple in-memory fallback for local dev without Supabase and deterministic tests. */
export class InMemoryDataStore implements DataStore {
  offices = new Map<string, OfficeRecord>();
  teams = new Map<string, TeamRecord>();
  members = new Map<string, MemberProfile>();
  blocked = new Set<string>();
  messages: ChatRecord[] = [];
  tokens = new Map<string, VerifiedUser>();
  private seq = 1;

  constructor(private readonly strictAuth = false) {}

  isConfigured(): boolean {
    return this.strictAuth;
  }

  async verifyUser(accessToken: string): Promise<VerifiedUser | null> {
    return this.tokens.get(accessToken) ?? null;
  }

  async findOfficeByInviteCode(inviteCode: string): Promise<OfficeRecord | null> {
    for (const o of this.offices.values()) {
      if (o.inviteCode === inviteCode) return o;
    }
    return null;
  }

  async getOfficeById(officeId: string): Promise<OfficeRecord | null> {
    return this.offices.get(officeId) ?? null;
  }

  async listTeams(officeId: string): Promise<TeamRecord[]> {
    return [...this.teams.values()].filter((t) => t.officeId === officeId);
  }

  async createTeam(input: CreateTeamInput): Promise<TeamRecord> {
    const existing = await this.listTeams(input.officeId);
    const usedSlugs = new Set(existing.map((t) => t.slug));
    const baseSlug = slugifyTeamName(input.name);
    let slug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }
    const accessMode: AccessMode = input.accessMode ?? "everyone";
    const rec: TeamRecord = {
      id: `team_${this.seq++}`,
      officeId: input.officeId,
      name: input.name,
      slug,
      color: input.color,
      isClosed: Boolean(input.isClosed),
      accessMode,
      inviteToken: accessMode === "team_only" ? generateInviteCode(20) : null,
    };
    this.teams.set(rec.id, rec);
    return rec;
  }

  async updateTeam(
    officeId: string,
    teamId: string,
    patch: UpdateTeamInput,
  ): Promise<TeamRecord | null> {
    const cur = this.teams.get(teamId);
    if (!cur || cur.officeId !== officeId) return null;
    const nextAccess = patch.accessMode ?? cur.accessMode;
    const next: TeamRecord = {
      ...cur,
      name: patch.name ?? cur.name,
      color: patch.color ?? cur.color,
      isClosed: patch.isClosed ?? cur.isClosed,
      accessMode: nextAccess,
      inviteToken: nextAccess === "everyone" ? null : (cur.inviteToken ?? generateInviteCode(20)),
    };
    this.teams.set(teamId, next);
    return next;
  }

  async deleteTeam(officeId: string, teamId: string): Promise<boolean> {
    const cur = this.teams.get(teamId);
    if (!cur || cur.officeId !== officeId) return false;
    this.teams.delete(teamId);
    for (const [k, m] of this.members.entries()) {
      if (m.officeId === officeId && m.teamId === teamId) {
        this.members.set(k, { ...m, teamId: null });
      }
    }
    return true;
  }

  async updateOfficeLayout(officeId: string, layoutConfig: LayoutConfig): Promise<void> {
    const o = this.offices.get(officeId);
    if (o) this.offices.set(officeId, { ...o, layoutConfig });
  }

  async getMember(officeId: string, userId: string): Promise<MemberProfile | null> {
    return this.members.get(`${officeId}:${userId}`) ?? null;
  }

  async upsertMember(input: UpsertMemberInput): Promise<MemberProfile> {
    const rec: MemberProfile = {
      officeId: input.officeId,
      userId: input.userId,
      displayName: input.displayName,
      avatarId: input.avatarId,
      teamId: input.teamId,
      role: input.role,
      lastSeen: new Date().toISOString(),
    };
    this.members.set(`${input.officeId}:${input.userId}`, rec);
    return rec;
  }

  async isBlocked(officeId: string, userId: string): Promise<boolean> {
    return this.blocked.has(`${officeId}:${userId}`);
  }

  async blockUser(officeId: string, userId: string): Promise<void> {
    this.blocked.add(`${officeId}:${userId}`);
  }

  async listMessages(officeId: string, areaId: string, limit: number): Promise<ChatRecord[]> {
    const filtered = this.messages.filter((m) => m.officeId === officeId && m.areaId === areaId);
    return filtered.slice(-limit);
  }

  async insertMessage(input: InsertMessageInput): Promise<ChatRecord> {
    const rec: ChatRecord = {
      id: `m_${this.seq++}`,
      officeId: input.officeId,
      areaId: input.areaId,
      userId: input.userId,
      displayName: input.displayName,
      body: input.body,
      createdAt: new Date().toISOString(),
    };
    this.messages.push(rec);
    // Bound memory usage in dev fallback mode.
    if (this.messages.length > 500) {
      this.messages.splice(0, this.messages.length - 500);
    }
    return rec;
  }

  async clearMessagesOlderThan(officeId: string, cutoffIso: string): Promise<number> {
    const before = this.messages.length;
    this.messages = this.messages.filter(
      (m) => !(m.officeId === officeId && m.createdAt < cutoffIso),
    );
    return before - this.messages.length;
  }
}
