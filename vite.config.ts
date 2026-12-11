import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import { apiPlugin } from "./server/vite-plugin.ts";

// MathJax 4 (label previews) and its Latin Modern font, served from
// node_modules while developing and copied into dist/ by `vite build`, so the
// app needs no network. MathJax loads its extensions and the font's glyph
// ranges from these folders as needed.
const MATHJAX_DIRS: Record<string, string> = {
  mathjax: "node_modules/mathjax",
  "mathjax-modern": "node_modules/@mathjax/mathjax-modern-font",
};
const skip = (rel: string) =>
  /^(sre|cjs|mjs|examples|tsconfig|def|chtml|a11y)(\/|$)|chtml|\.(cjs|mjs|md|ts)$/.test(rel);

function mathjaxPlugin(): Plugin {
  return {
    name: "mathjax-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = req.url?.split("?")[0].match(/^\/(mathjax|mathjax-modern)\/(.+)$/);
        if (!m) return next();
        const file = path.resolve(MATHJAX_DIRS[m[1]], m[2]);
        if (!file.startsWith(path.resolve(MATHJAX_DIRS[m[1]])) || !fs.existsSync(file)) return next();
        res.setHeader("Content-Type", "text/javascript");
        fs.createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      for (const [name, src] of Object.entries(MATHJAX_DIRS)) {
        fs.cpSync(src, path.join("dist", name), {
          recursive: true,
          filter: (f) => !skip(path.relative(src, f)),
        });
      }
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), apiPlugin(), mathjaxPlugin()],
  server: { port: 5173, strictPort: true },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    testTimeout: 60_000,
  },
} as any);
