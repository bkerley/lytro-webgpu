// Dev-server only, and only when LYTRO_DEV_DATA is set: serves the read-only
// /data mount so the app can be driven with full-size files while testing.
import { createReadStream, statSync } from "node:fs";
import { basename } from "node:path";
import type { Plugin } from "vite";

export function serveData(): Plugin {
  return {
    name: "serve-data",
    apply: "serve",
    configureServer(server) {
      if (!process.env.LYTRO_DEV_DATA) return;
      server.middlewares.use("/__data/", (req, res) => {
        const path = `/data/${basename(decodeURIComponent(req.url ?? ""))}`;
        try {
          res.setHeader("Content-Length", statSync(path).size);
          createReadStream(path).pipe(res);
        } catch {
          res.statusCode = 404;
          res.end();
        }
      });
    },
  };
}
