import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  esbuild: { jsx: "automatic" },
  server: { host: "127.0.0.1" },
  plugins: [{
    name: "warm-required-controller",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_, { bundle }) {
        const controller = Object.values(bundle ?? {}).find(chunk =>
          chunk.type === "chunk" && chunk.isDynamicEntry && chunk.name === "app-controller");
        if (!controller) throw new Error("Startup controller chunk not found");
        // A classic script at the end of body waits for the head stylesheet. A head
        // modulepreload competes with first paint; importing here would execute too early.
        return [{ tag: "script", injectTo: "body", attrs: { "data-controller": `./${controller.fileName}` },
          children: `(() => {
    const link = document.createElement("link");
    if (!link.relList.supports?.("modulepreload")) return;
    link.rel = "modulepreload";
    link.crossOrigin = "anonymous";
    link.href = document.currentScript.dataset.controller;
    document.head.append(link);
  })();` }];
      },
    },
  }],
  build: { target: ["chrome90", "firefox91", "safari15.4"], outDir: "dist", assetsDir: "react-assets", emptyOutDir: true }
});
