import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

export default defineConfig({
  base: "./",
  plugins: [react(), tailwind()],
  server: { host: "127.0.0.1", strictPort: true },
  build: {
    outDir: "dist/renderer",
    emptyOutDir: true,
    sourcemap: false,
    rolldownOptions: {
      input: {
        projects: fileURLToPath(new URL("./projects.html", import.meta.url)),
        catalogue: fileURLToPath(new URL("./index.html", import.meta.url)),
        events: fileURLToPath(new URL("./events-spike.html", import.meta.url)),
        diff: fileURLToPath(new URL("./diff-spike.html", import.meta.url)),
      },
    },
  },
});
