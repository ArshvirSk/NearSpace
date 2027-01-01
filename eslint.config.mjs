import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/.next-test/**",
      "**/dist/**",
      "**/coverage/**",
      "**/playwright-report/**",
      "**/test-results/**",
      "**/next-env.d.ts",
      "docs/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    files: ["apps/realtime/**/*.ts", "packages/**/*.ts", "**/*.mjs", "**/*.config.ts"],
    languageOptions: { globals: globals.node },
  },
  ...nextCoreWebVitals.map((c) => ({ ...c, files: ["apps/web/**/*.{ts,tsx,js,jsx,mjs}"] })),
  {
    files: ["apps/web/**/*.{ts,tsx,js,jsx,mjs}"],
    settings: { next: { rootDir: "apps/web" } },
  },
);
