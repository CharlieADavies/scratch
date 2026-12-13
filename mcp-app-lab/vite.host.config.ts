import { defineConfig } from "vite";

export default defineConfig({
  root: "host",
  build: {
    outDir: "../dist/host",
    emptyOutDir: true,
    target: "es2022",
  },
});
