import { createReadStream, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { defineConfig, lazyPlugins, loadEnv, type Plugin } from "vite-plus";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

/**
 * Serves a Gaia octree (`pnpm ingest gaia-octree`) at /gaia-octree in development, from the
 * directory GAIA_OCTREE_DIR names in frontend/.env.local. The Gaia app draws its field from
 * there (src/components/apps/gaia/field/); without it, the app draws none.
 */
function gaiaOctree(): Plugin {
  let dir = "";
  const missing = (res: import("node:http").ServerResponse) => {
    res.statusCode = 404;
    res.end();
  };
  return {
    name: "arcosmos-gaia-octree",
    apply: "serve",
    configResolved(config) {
      dir = loadEnv(config.mode, config.root, "GAIA_").GAIA_OCTREE_DIR ?? "";
    },
    configureServer(server) {
      server.middlewares.use("/gaia-octree", (req, res) => {
        if (!dir) return missing(res);
        const root = resolve(dir);
        const file = resolve(root, `.${decodeURIComponent((req.url ?? "/").split("?")[0])}`);
        let size: number;
        try {
          const stat = statSync(file);
          if (!file.startsWith(root + sep) || !stat.isFile()) return missing(res);
          size = stat.size;
        } catch {
          return missing(res);
        }
        res.setHeader(
          "Content-Type",
          file.endsWith(".json") ? "application/json" : "application/octet-stream",
        );
        res.setHeader("Content-Length", String(size));
        // A node evicted from the GPU and wanted again comes from the browser's cache.
        res.setHeader("Cache-Control", "max-age=3600");
        createReadStream(file).pipe(res);
      });
    },
  };
}

const config = defineConfig({
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  resolve: { tsconfigPaths: true },
  // Unit tests (`vp test`) import plain modules and need none of these. The Cloudflare
  // plugin would also try to run each test inside a Worker, which fails to start.
  plugins: lazyPlugins(() =>
    process.env.VITEST
      ? []
      : [
          gaiaOctree(),
          devtools(),
          cloudflare({ viteEnvironment: { name: "ssr" } }),
          tailwindcss(),
          tanstackStart(),
          viteReact(),
        ],
  ),
});

export default config;
