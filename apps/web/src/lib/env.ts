import { z } from "zod";

/** Only NEXT_PUBLIC_* values. Secrets must never be read in the web app's client code. */
const publicEnvSchema = z.object({
  NEXT_PUBLIC_REALTIME_URL: z.url().default("ws://localhost:2567"),
  NEXT_PUBLIC_SUPABASE_URL: z.url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export function parsePublicEnv(source: Record<string, string | undefined>): PublicEnv {
  return publicEnvSchema.parse(source);
}
