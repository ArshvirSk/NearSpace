import { buildServer } from "./server";

const port = Number(process.env.PORT ?? 2567);

const server = buildServer();
await server.listen(port);
// Log lifecycle only. Never log audio, video or chat text.
console.log(`realtime listening on :${port}`);
