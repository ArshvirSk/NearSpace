import { createEndpoint, createRouter, defineRoom, defineServer, matchMaker } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import {
  EMPTY_LAYOUT_CONFIG,
  inviteCodeSchema,
  type FloorTheme,
  type LayoutConfig,
  type MemberProfile,
  type TemplateId,
} from "@nearspace/shared";
import { createOfficeRoom, type OfficeRoomLimits } from "./OfficeRoom";
import {
  allowedOriginsFromEnv,
  livekitConfigFromEnv,
  parseServerEnv,
  supabaseConfigFromEnv,
} from "./env";
import { LiveKitMediaService, type MediaService } from "./media";
import { InMemoryDataStore, SupabaseDataStore, toPublicTeam, type DataStore } from "./store";

/** Phase 1-3 local dev office room id (used when Supabase is not configured). */
export const MAIN_OFFICE_ID = "main";

export interface BuildServerOptions {
  mediaService?: MediaService;
  dataStore?: DataStore;
  allowedOrigins?: Set<string>;
  roomLimits?: OfficeRoomLimits;
}

/** Tracks in-flight room creations so concurrent joins for one office never fork two rooms. */
const ensuringRooms = new Map<string, Promise<string>>();

async function ensureOfficeRoom(office: {
  id: string;
  ownerId: string | null;
  isDemo: boolean;
  maxPeople?: number;
  templateId?: TemplateId;
  floorTheme?: FloorTheme;
  layoutConfig?: LayoutConfig;
}): Promise<string> {
  const existing = ensuringRooms.get(office.id);
  if (existing) return existing;

  const task = (async () => {
    const rooms = await matchMaker.query({ name: "office" });
    if (rooms.some((r) => r.roomId === office.id)) return office.id;
    await matchMaker.createRoom("office", {
      roomId: office.id,
      officeId: office.id,
      ownerId: office.ownerId,
      isDemo: office.isDemo,
      maxPeople: office.maxPeople,
      templateId: office.templateId,
      floorTheme: office.floorTheme,
      layoutConfig: office.layoutConfig,
    });
    return office.id;
  })().finally(() => {
    ensuringRooms.delete(office.id);
  });

  ensuringRooms.set(office.id, task);
  return task;
}

function bearerToken(request: Request | undefined): string | null {
  const header = request?.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m?.[1]?.trim() || null;
}

function corsHeaders(
  request: Request | undefined,
  allowedOrigins: Set<string>,
): Record<string, string> {
  const origin = request?.headers.get("origin") ?? "";
  const allow = allowedOrigins.has(origin) ? origin : (allowedOrigins.values().next().value ?? "*");
  return {
    "content-type": "application/json",
    "access-control-allow-origin": allow,
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
    vary: "Origin",
  };
}

export function buildServer(options: BuildServerOptions = {}) {
  const env = parseServerEnv(process.env);
  const media = options.mediaService ?? new LiveKitMediaService(livekitConfigFromEnv(env));
  const store =
    options.dataStore ??
    (supabaseConfigFromEnv(env)
      ? new SupabaseDataStore(supabaseConfigFromEnv(env))
      : new InMemoryDataStore(false));
  const allowedOrigins = options.allowedOrigins ?? allowedOriginsFromEnv(env);

  const health = createEndpoint("/health", { method: "GET" }, async () => ({
    status: "ok" as const,
    uptimeSeconds: Math.round(process.uptime()),
  }));

  const presence = createEndpoint("/presence", { method: "GET" }, async (ctx) => {
    const headers = corsHeaders(ctx.request, allowedOrigins);
    const rooms = await matchMaker.query({ name: "office" });
    const counts: Record<string, number> = {};
    for (const r of rooms) {
      counts[r.roomId] = r.clients;
    }
    return new Response(JSON.stringify({ counts }), { status: 200, headers });
  });

  const resolveOffice = createEndpoint("/offices/:inviteCode", { method: "GET" }, async (ctx) => {
    const headers = corsHeaders(ctx.request, allowedOrigins);
    const rawCode = (ctx.params as { inviteCode?: string }).inviteCode ?? "";
    const parsed = inviteCodeSchema.safeParse(rawCode);
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: "invalid_invite" }), {
        status: 400,
        headers,
      });
    }
    if (!store.isConfigured()) {
      // Check seeded/in-memory offices first (e.g. NEARSPACE_TEST_DB=1 studio-test).
      const seeded = await store.findOfficeByInviteCode(parsed.data);
      if (seeded) {
        const teams = (await store.listTeams(seeded.id)).map(toPublicTeam);
        const roomId = await ensureOfficeRoom(seeded);
        return new Response(
          JSON.stringify({
            officeId: seeded.id,
            roomId,
            name: seeded.name,
            isDemo: seeded.isDemo,
            templateId: seeded.templateId,
            floorTheme: seeded.floorTheme,
            maxPeople: seeded.maxPeople,
            layoutConfig: seeded.layoutConfig ?? EMPTY_LAYOUT_CONFIG,
            authRequired: false,
            teams,
            rememberedMember: null,
            isBlocked: false,
          }),
          { status: 200, headers },
        );
      }

      // Local dev fallback when Supabase is not configured.
      const roomId = await ensureOfficeRoom({
        id: MAIN_OFFICE_ID,
        ownerId: null,
        isDemo: parsed.data === "demo",
      });
      return new Response(
        JSON.stringify({
          officeId: MAIN_OFFICE_ID,
          roomId,
          name: parsed.data === "demo" ? "Nearspace Demo" : "Local Office",
          isDemo: parsed.data === "demo",
          templateId: "company",
          floorTheme: "warm",
          maxPeople: 30,
          layoutConfig: EMPTY_LAYOUT_CONFIG,
          authRequired: false,
          teams: [],
          rememberedMember: null,
          isBlocked: false,
        }),
        { status: 200, headers },
      );
    }

    const office = await store.findOfficeByInviteCode(parsed.data);
    if (!office) {
      return new Response(JSON.stringify({ error: "invalid_invite" }), {
        status: 404,
        headers,
      });
    }

    const teams = (await store.listTeams(office.id)).map(toPublicTeam);

    // If caller supplied a Supabase access token, check block list BEFORE returning saved profile.
    let rememberedMember: MemberProfile | null = null;
    let isBlocked = false;
    const token = bearerToken(ctx.request);
    if (token) {
      const user = await store.verifyUser(token);
      if (user) {
        isBlocked = await store.isBlocked(office.id, user.userId);
        if (!isBlocked) {
          rememberedMember = await store.getMember(office.id, user.userId);
        }
      }
    }

    const roomId = await ensureOfficeRoom(office);
    return new Response(
      JSON.stringify({
        officeId: office.id,
        roomId,
        name: office.name,
        isDemo: office.isDemo,
        templateId: office.templateId,
        floorTheme: office.floorTheme,
        maxPeople: office.maxPeople,
        layoutConfig: office.layoutConfig ?? EMPTY_LAYOUT_CONFIG,
        authRequired: true,
        teams,
        rememberedMember,
        isBlocked,
      }),
      { status: 200, headers },
    );
  });

  return defineServer({
    transport: new WebSocketTransport(),
    rooms: { office: defineRoom(createOfficeRoom(media, store, options.roomLimits)) },
    routes: createRouter({ health, presence, resolveOffice }),
  });
}

export async function startServer(port: number, options: BuildServerOptions = {}) {
  const server = buildServer(options);
  await server.listen(port);
  await matchMaker.createRoom("office", { roomId: MAIN_OFFICE_ID, officeId: MAIN_OFFICE_ID });
  return server;
}
