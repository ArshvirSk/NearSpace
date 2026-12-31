import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node22",
  clean: true,
  // Bundle the TS-source workspace package; keep real npm deps external.
  noExternal: ["@nearspace/shared"],
});
