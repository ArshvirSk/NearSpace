import { describe, expect, it } from "vitest";
import { classifyMediaError, describeMediaError } from "./deviceCheck";

describe("classifyMediaError", () => {
  it("maps standard DOMException names to friendly kinds", () => {
    expect(classifyMediaError({ name: "NotAllowedError" })).toBe("denied");
    expect(classifyMediaError({ name: "PermissionDeniedError" })).toBe("denied");
    expect(classifyMediaError({ name: "NotFoundError" })).toBe("not_found");
    expect(classifyMediaError({ name: "NotReadableError" })).toBe("in_use");
    expect(classifyMediaError({ name: "OverconstrainedError" })).toBe("unsupported");
    expect(classifyMediaError(new Error("boom"))).toBe("error");
    expect(classifyMediaError("nope")).toBe("error");
  });
});

describe("describeMediaError", () => {
  it("explains how to fix denied permission and lets the user continue", () => {
    const msg = describeMediaError("denied", "microphone");
    expect(msg.toLowerCase()).toContain("address bar");
    expect(msg.toLowerCase()).toContain("allow");
    expect(msg.toLowerCase()).toContain("still enter");
  });

  it("mentions another app when device is in use", () => {
    expect(describeMediaError("in_use", "camera").toLowerCase()).toContain("another app");
  });
});
