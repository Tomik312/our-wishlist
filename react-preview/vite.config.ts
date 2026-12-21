import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  esbuild: { jsx: "automatic" },
  server: { host: "127.0.0.1" },
  build: { target: ["chrome90", "firefox91", "safari15.4"], outDir: "dist", assetsDir: "react-assets", emptyOutDir: true }
});
