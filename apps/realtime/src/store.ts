import type { ChatRecord } from "@nearspace/shared";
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
}

export interface InsertMessageInput {
  officeId: string;
  areaId: string;
  userId: string;
  displayName: string;
  body: string;
}

export interface DataStore {
  /** True when backed by Supabase (strict auth, persistence and blocking enforced). */
  isConfigured(): boolean;
  verifyUser(accessToken: string): Promise<VerifiedUser | null>;
  findOfficeByInviteCode(inviteCode: string): Promise<OfficeRecord | null>;
  getOfficeById(officeId: string): Promise<OfficeRecord | null>;
  isBlocked(officeId: string, userId: string): Promise<boolean>;
  blockUser(officeId: string, userId: string): Promise<void>;
  listMessages(officeId: string, areaId: string, limit: number): Promise<ChatRecord[]>;
  insertMessage(input: InsertMessageInput): Promise<ChatRecord>;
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

const mapOffice = (row: OfficeRow): OfficeRecord => ({
  id: row.id,
  ownerId: row.owner_id,
  name: row.name,
  inviteCode: row.invite_code,
  isDemo: row.is_demo,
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
    const { data, error } = await this.client
      .from("offices")
      .select("id, owner_id, name, invite_code, is_demo")
      .eq("invite_code", inviteCode)
      .maybeSingle<OfficeRow>();
    if (error) {
      console.log(`db error op=findOfficeByInviteCode code=${error.code}`);
      return null;
    }
    return data ? mapOffice(data) : null;
  }

  async getOfficeById(officeId: string): Promise<OfficeRecord | null> {
    if (!this.client) return null;
    const { data, error } = await this.client
      .from("offices")
      .select("id, owner_id, name, invite_code, is_demo")
      .eq("id", officeId)
      .maybeSingle<OfficeRow>();
    if (error) {
      console.log(`db error op=getOfficeById code=${error.code}`);
      return null;
    }
    return data ? mapOffice(data) : null;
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
}

/** Simple in-memory fallback for local dev without Supabase and deterministic tests. */
export class InMemoryDataStore implements DataStore {
  offices = new Map<string, OfficeRecord>();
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
}
