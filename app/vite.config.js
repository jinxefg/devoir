import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./" — the app deploys as a subdirectory of jinxefg.github.io
// (…/devoir/), the same ritual as Mutoscope and Pulsar.
export default defineConfig({
  base: "./",
  plugins: [react()],
});
