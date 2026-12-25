import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // Relative paths, so that the site works in a folder such as /query-visualizer/.
  base: "./",
  // Most of the size is the SQL parser, which the first screen already needs.
  // Compressed, everything together is about 140 kB.
  build: { chunkSizeWarningLimit: 700 },
  // Some tests check large trees, which takes a while on a busy computer.
  test: { testTimeout: 30_000 },
});
