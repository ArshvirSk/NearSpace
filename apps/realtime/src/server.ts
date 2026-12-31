import { createEndpoint, createRouter, defineServer } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";

const health = createEndpoint("/health", { method: "GET" }, async () => ({
  status: "ok" as const,
  uptimeSeconds: Math.round(process.uptime()),
}));

/** Phase 0: no rooms yet. The office room arrives in Phase 1. */
export function buildServer() {
  return defineServer({
    transport: new WebSocketTransport(),
    rooms: {},
    routes: createRouter({ health }),
  });
}
