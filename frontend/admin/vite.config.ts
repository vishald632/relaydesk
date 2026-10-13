import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve(import.meta.dirname),
  base: "/console-assets/",
  plugins: [react()],
  build: {
    outDir: resolve(import.meta.dirname, "../../dist/admin-ui"),
    emptyOutDir: true,
    sourcemap: true,
    target: "es2022",
  },
});
