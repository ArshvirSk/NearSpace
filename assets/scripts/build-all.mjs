// Rebuilds all NearSpace art assets, Tiled maps, and optimized previews in order.
// Run: pnpm assets:build [-- --rebuild-tiles]

import { execFileSync } from "node:child_process";
import { existsSync, rmSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const scripts = [
  "build-assets.mjs",
  "build-map-studio.mjs",
  "build-map-company.mjs",
  "build-map-campus.mjs",
];
const rebuildTiles = process.argv.includes("--rebuild-tiles");

for (const script of scripts) {
  console.log(`\n==> ${script}`);
  const args = [resolve(here, script)];
  if (script === "build-assets.mjs" && rebuildTiles) args.push("--rebuild-tiles");
  execFileSync(process.execPath, args, { stdio: "inherit" });
}

const assetDir = resolve(here, "../../apps/web/public/assets");
for (const template of ["studio", "company", "campus"]) {
  const pngPath = resolve(assetDir, `map-preview-${template}.png`);
  const webpPath = resolve(assetDir, `map-preview-${template}.webp`);
  if (!existsSync(pngPath)) throw new Error(`Expected generated preview at ${pngPath}`);

  const pngBytes = statSync(pngPath).size;
  await sharp(pngPath).webp({ lossless: true, effort: 6 }).toFile(webpPath);
  const webpBytes = statSync(webpPath).size;
  rmSync(pngPath);
  console.log(
    `Optimized ${template} preview: ${(pngBytes / 1024).toFixed(1)} KiB PNG → ${(webpBytes / 1024).toFixed(1)} KiB lossless WebP`,
  );
}
