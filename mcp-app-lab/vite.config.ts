import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// The view must be a single HTML document: hosts load it from resources/read
// into a srcdoc iframe, so there is no URL to fetch chunks from.
export default defineConfig({
  root: "app",
  plugins: [react(), viteSingleFile()],
  build: {
    outDir: "../dist/app",
    emptyOutDir: true,
    target: "es2022",
  },
});
