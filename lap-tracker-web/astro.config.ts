import { defineConfig } from "astro/config";

const path = (relative: string) => decodeURIComponent(new URL(relative, import.meta.url).pathname);

export default defineConfig({
  vite: {
    resolve: {
      alias: {
        "@lap-tracker": path("../lap-tracker/src"),
        "bun:sqlite": path("./src/worker/bun-sqlite.ts"),
      },
      // lap-tracker may have its own node_modules; its source must still use this app's copies.
      dedupe: ["elysia", "zod"],
    },
    worker: { format: "es" },
    // Pre-bundling would separate sqlite-wasm's module from the .wasm file it loads.
    // The rest is only reached through the worker, too late to be found without reloading the page.
    optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"], include: ["elysia", "zod"] },
    server: { fs: { allow: [path("."), path("../lap-tracker/src")] } },
  },
});
