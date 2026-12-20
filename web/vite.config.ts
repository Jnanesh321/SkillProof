import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  envDir: "..",
  envPrefix: ["VITE_", "PUBLIC_"],
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    proxy: {
      "/api": "http://localhost:4000",
      "/.well-known": "http://localhost:4000",
    },
  },
});
