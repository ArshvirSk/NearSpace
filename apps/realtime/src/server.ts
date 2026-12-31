import { createEndpoint, createRouter, defineRoom, defineServer, matchMaker } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { createOfficeRoom } from "./OfficeRoom";
import { livekitConfigFromEnv, parseServerEnv } from "./env";
import { LiveKitMediaService, type MediaService } from "./media";

const health = createEndpoint("/health", { method: "GET" }, async () => ({
  status: "ok" as const,
  uptimeSeconds: Math.round(process.uptime()),
}));

export interface BuildServerOptions {
  mediaService?: MediaService;
}

export function buildServer(options: BuildServerOptions = {}) {
  const media =
    options.mediaService ??
    new LiveKitMediaService(livekitConfigFromEnv(parseServerEnv(process.env)));
  return defineServer({
    transport: new WebSocketTransport(),
    rooms: { office: defineRoom(createOfficeRoom(media)) },
    routes: createRouter({ health }),
  });
}

/** Phase 1-2 have a single office. Phase 4 creates one room per office. */
export const MAIN_OFFICE_ID = "main";

export async function startServer(port: number, options: BuildServerOptions = {}) {
  const server = buildServer(options);
  await server.listen(port);
  await matchMaker.createRoom("office", { roomId: MAIN_OFFICE_ID });
  return server;
}
