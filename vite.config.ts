import { defineConfig } from "vite";
import { serveData } from "./dev/serve-data.ts";

export default defineConfig({
  plugins: [serveData()],
});
