import { livekitConfigFromEnv, parseServerEnv, supabaseConfigFromEnv } from "./env";
import { startServer } from "./server";

const env = parseServerEnv(process.env);
const mediaConfigured = livekitConfigFromEnv(env) !== null;
const supabaseConfigured = supabaseConfigFromEnv(env) !== null;

await startServer(env.PORT);
// Log lifecycle only. Never log tokens, secrets, audio, video or chat text.
console.log(
  `realtime listening on :${env.PORT} livekit=${mediaConfigured ? "configured" : "off"} supabase=${supabaseConfigured ? "configured" : "off"}`,
);
