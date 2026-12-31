import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer } from "./server";

const port = 25670 + Math.floor(Math.random() * 1000);
const server = buildServer();

beforeAll(async () => {
  await server.listen(port);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
});

describe("realtime server", () => {
  it("answers GET /health", async () => {
    const res = await fetch(`http://localhost:${port}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("ok");
  });

  it("answers GET /presence with live room counts", async () => {
    const res = await fetch(`http://localhost:${port}/presence`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { counts: Record<string, number> };
    expect(typeof body.counts).toBe("object");
  });
});
