// Rebuilds all Nearspace art assets, Tiled maps, and preview PNGs in order.
// Run: pnpm assets:build

import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const scripts = [
  "build-assets.mjs",
  "build-map-studio.mjs",
  "build-map-company.mjs",
  "build-map-campus.mjs",
];

for (const script of scripts) {
  console.log(`\n==> ${script}`);
  execFileSync(process.execPath, [resolve(here, script)], { stdio: "inherit" });
}
