import { describe, expect, it } from "vitest";
import { parsePublicEnv } from "./env";

describe("parsePublicEnv", () => {
  it("applies the local realtime default", () => {
    expect(parsePublicEnv({}).NEXT_PUBLIC_REALTIME_URL).toBe("ws://localhost:2567");
  });
  it("rejects a malformed URL", () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_REALTIME_URL: "nope" })).toThrow();
  });
});
