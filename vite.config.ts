import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // Some tests check large trees, which takes a while on a busy computer.
  test: { testTimeout: 30_000 },
});
