import { defineConfig } from "vitest/config";
import { csp } from "./dev/csp.ts";
import { serveData } from "./dev/serve-data.ts";

export default defineConfig({
  // relative paths, so the build works under any subpath (GitHub Pages)
  base: "./",
  // the page lives with its sources; everything else stays relative to here
  root: "src",
  test: { root: import.meta.dirname },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    // the polyfill preloads with fetch(), which the built page's policy forbids
    modulePreload: { polyfill: false },
    rolldownOptions: {
      output: {
        // LICENSE has no extension, and static hosts go by it: without one,
        // following the link downloads the file instead of showing it
        assetFileNames: ({ names }) =>
          names.includes("LICENSE") ? "assets/LICENSE-[hash].txt" : "assets/[name]-[hash][extname]",
      },
    },
  },
  plugins: [csp(), serveData()],
});
