import { z } from "zod";

const serverEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(2567),
  ALLOWED_ORIGINS: z.string().default("http://localhost:3000"),
  LIVEKIT_URL: z.string().trim().optional(),
  LIVEKIT_API_KEY: z.string().trim().optional(),
  LIVEKIT_API_SECRET: z.string().trim().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  return serverEnvSchema.parse(source);
}

export function livekitConfigFromEnv(env: ServerEnv): {
  url: string;
  apiKey: string;
  apiSecret: string;
} | null {
  if (!env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET) return null;
  if (!/^wss?:\/\//.test(env.LIVEKIT_URL)) return null;
  return {
    url: env.LIVEKIT_URL,
    apiKey: env.LIVEKIT_API_KEY,
    apiSecret: env.LIVEKIT_API_SECRET,
  };
}
