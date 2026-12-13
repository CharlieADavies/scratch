import { defineConfig, type Plugin } from "vite";

// sqlite-wasm locates sqlite3.wasm with `new URL("sqlite3.wasm", import.meta.url)`.
// In library mode Vite would inline that as a 1.2 MB base64 data: URL. We hand
// the bytes to the worker ourselves (resources/read or fetch), so strip it.
const noWasmInline = (): Plugin => ({
  name: "no-wasm-inline",
  enforce: "pre",
  transform(code, id) {
    if (!id.includes("sqlite-wasm")) return;
    return code
      .replace(/new URL\("sqlite3\.wasm", import\.meta\.url\)\.href/g, '"sqlite3.wasm"')
      .replace(/new URL\("sqlite3-opfs-async-proxy\.js", import\.meta\.url\)/g, 'new URL("sqlite3-opfs-async-proxy.js", self.location.href)');
  },
});

// Builds the SQLite worker into one self-contained classic script (build/sqlite-worker.js),
// which the view imports as a string (?raw) and starts from a blob: URL.
// Classic, not module: in an opaque-origin view (sandbox without allow-same-origin)
// Chromium refuses blob: *module* workers but still runs classic ones.
export default defineConfig({
  plugins: [noWasmInline()],
  build: {
    outDir: "build",
    emptyOutDir: false,
    minify: "oxc",
    lib: {
      entry: "app/src/db/sqlite-worker.ts",
      formats: ["iife"],
      name: "sqliteWorker",
      fileName: () => "sqlite-worker.js",
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
