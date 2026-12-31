import { MEDIA_TOKEN_TTL_S, livekitRoomName } from "@nearspace/shared";
import { TokenVerifier } from "livekit-server-sdk";
import { describe, expect, it } from "vitest";
import { livekitConfigFromEnv, parseServerEnv } from "./env";
import { LiveKitMediaService, livekitHttpUrl, type MediaServiceError } from "./media";

describe("env", () => {
  it("treats missing or non-ws LiveKit config as unconfigured", () => {
    expect(livekitConfigFromEnv(parseServerEnv({}))).toBeNull();
    expect(
      livekitConfigFromEnv(
        parseServerEnv({
          LIVEKIT_URL: "https://wrong.example",
          LIVEKIT_API_KEY: "key",
          LIVEKIT_API_SECRET: "secret",
        }),
      ),
    ).toBeNull();
    expect(
      livekitConfigFromEnv(
        parseServerEnv({
          LIVEKIT_URL: "wss://example.livekit.cloud",
          LIVEKIT_API_KEY: "key",
          LIVEKIT_API_SECRET: "secret",
        }),
      ),
    ).toEqual({
      url: "wss://example.livekit.cloud",
      apiKey: "key",
      apiSecret: "secret",
    });
  });
});

describe("LiveKitMediaService", () => {
  it("converts ws/wss URLs to http/https for RoomServiceClient", () => {
    expect(livekitHttpUrl("wss://proj.livekit.cloud")).toBe("https://proj.livekit.cloud");
    expect(livekitHttpUrl("ws://localhost:7880")).toBe("http://localhost:7880");
  });

  it("throws media_unavailable when not configured", async () => {
    const svc = new LiveKitMediaService(null);
    expect(svc.isConfigured()).toBe(false);
    await expect(
      svc.issueToken({ officeId: "main", areaId: "open", identity: "u1", name: "Asha" }),
    ).rejects.toMatchObject({ code: "media_unavailable" } satisfies Partial<MediaServiceError>);
    await expect(
      svc.removeParticipant({ officeId: "main", areaId: "open", identity: "u1" }),
    ).resolves.toBeUndefined();
  });

  it("signs a short-lived JWT scoped strictly to the requested room", async () => {
    const apiKey = "APITESTKEY12345";
    const apiSecret = "secret_value_long_enough_for_hs256_signing_123456";
    const svc = new LiveKitMediaService({
      url: "wss://example.livekit.cloud",
      apiKey,
      apiSecret,
    });
    expect(svc.isConfigured()).toBe(true);

    const payload = await svc.issueToken({
      officeId: "main",
      areaId: "room-a",
      identity: "user_42",
      name: "Asha",
    });
    const expectedRoom = livekitRoomName("main", "room-a");
    expect(payload.roomName).toBe(expectedRoom);
    expect(payload.areaId).toBe("room-a");
    expect(payload.identity).toBe("user_42");
    expect(payload.url).toBe("wss://example.livekit.cloud");

    const claims = await new TokenVerifier(apiKey, apiSecret).verify(payload.token);
    expect(claims.sub).toBe("user_42");
    expect(claims.name).toBe("Asha");
    expect(claims.video?.roomJoin).toBe(true);
    expect(claims.video?.room).toBe(expectedRoom);
    expect(claims.video?.canPublish).toBe(true);
    expect(claims.video?.canSubscribe).toBe(true);
    expect(claims.video?.canPublishData).toBe(false);
    // Default tokens forbid screen share until the server grants the area lock.
    expect(claims.video?.canPublishSources).toEqual(["camera", "microphone"]);
    const lifetime = (claims.exp ?? 0) - (claims.nbf ?? claims.iat ?? 0);
    expect(lifetime).toBeGreaterThan(0);
    expect(lifetime).toBeLessThanOrEqual(MEDIA_TOKEN_TTL_S + 5);

    const sharePayload = await svc.issueToken({
      officeId: "main",
      areaId: "room-a",
      identity: "user_42",
      name: "Asha",
      allowScreenShare: true,
    });
    const shareClaims = await new TokenVerifier(apiKey, apiSecret).verify(sharePayload.token);
    expect(shareClaims.video?.canPublishSources).toEqual([
      "camera",
      "microphone",
      "screen_share",
      "screen_share_audio",
    ]);

    // Town Hall non-speaker listener token must forbid publishing any tracks.
    const listenerPayload = await svc.issueToken({
      officeId: "main",
      areaId: "town-hall",
      identity: "user_listener",
      name: "Listener",
      canPublish: false,
      allowScreenShare: true,
    });
    expect(listenerPayload.canPublish).toBe(false);
    const listenerClaims = await new TokenVerifier(apiKey, apiSecret).verify(listenerPayload.token);
    expect(listenerClaims.video?.canPublish).toBe(false);
    expect(listenerClaims.video?.canSubscribe).toBe(true);
    expect(listenerClaims.video?.canPublishSources).toEqual([]);
  });
});
