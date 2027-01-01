import { defineConfig } from "vite";
import { serveData } from "./dev/serve-data.ts";

export default defineConfig({
  // relative paths, so the build works under any subpath (GitHub Pages)
  base: "./",
  build: {
    rolldownOptions: {
      output: {
        // LICENSE has no extension, and static hosts go by it: without one,
        // following the link downloads the file instead of showing it
        assetFileNames: ({ names }) =>
          names.includes("LICENSE") ? "assets/LICENSE-[hash].txt" : "assets/[name]-[hash][extname]",
      },
    },
  },
  plugins: [serveData()],
});
