import { livekitConfigFromEnv, parseServerEnv, supabaseConfigFromEnv } from "./env";
import { startServer } from "./server";
import { InMemoryDataStore } from "./store";

const env = parseServerEnv(process.env);
const useTestDb = process.env.NEARSPACE_TEST_DB === "1";
const mediaConfigured = !useTestDb && livekitConfigFromEnv(env) !== null;
const supabaseConfigured = !useTestDb && supabaseConfigFromEnv(env) !== null;

const dataStore = useTestDb ? new InMemoryDataStore(false) : undefined;
if (dataStore) {
  dataStore.offices.set("demo-test-office", {
    id: "demo-test-office",
    ownerId: null,
    name: "Nearspace Demo",
    inviteCode: "demo",
    isDemo: true,
    templateId: "company",
    floorTheme: "warm",
    maxPeople: 30,
  });
  dataStore.offices.set("studio-test-office", {
    id: "studio-test-office",
    ownerId: null,
    name: "Nearspace Studio",
    inviteCode: "studio-test",
    isDemo: false,
    templateId: "studio",
    floorTheme: "warm",
    maxPeople: 10,
  });
  dataStore.offices.set("campus-test-office", {
    id: "campus-test-office",
    ownerId: null,
    name: "Nearspace Campus",
    inviteCode: "campus-test",
    isDemo: false,
    templateId: "campus",
    floorTheme: "warm",
    maxPeople: 40,
  });
}

await startServer(env.PORT, dataStore ? { dataStore } : undefined);
// Log lifecycle only. Never log tokens, secrets, audio, video or chat text.
console.log(
  `realtime listening on :${env.PORT} livekit=${mediaConfigured ? "configured" : "off"} supabase=${supabaseConfigured ? "configured" : "off"}${useTestDb ? " mode=test-db" : ""}`,
);
