import { defineConfig } from "vite";

// Bundles the server function, with everything it needs, into one file.
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true, target: "webworker" },
  build: {
    ssr: "src/server/main.ts",
    outDir: "supabase/functions/check-answers",
    rollupOptions: { output: { entryFileNames: "index.js", codeSplitting: false } },
  },
});
