import { defineConfig } from "vite";
import { serveData } from "./dev/serve-data";

export default defineConfig({
  plugins: [serveData()],
});
