import { createEndpoint, createRouter, defineRoom, defineServer, matchMaker } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { OfficeRoom } from "./OfficeRoom";

const health = createEndpoint("/health", { method: "GET" }, async () => ({
  status: "ok" as const,
  uptimeSeconds: Math.round(process.uptime()),
}));

export function buildServer() {
  return defineServer({
    transport: new WebSocketTransport(),
    rooms: { office: defineRoom(OfficeRoom) },
    routes: createRouter({ health }),
  });
}

/** Phase 1 has a single office. Phase 4 creates one room per office. */
export const MAIN_OFFICE_ID = "main";

export async function startServer(port: number) {
  const server = buildServer();
  await server.listen(port);
  await matchMaker.createRoom("office", { roomId: MAIN_OFFICE_ID });
  return server;
}
