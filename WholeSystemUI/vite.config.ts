import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// One app for the Client, Warehouse Worker and Delivery Worker pages (REDESIGN_BRIEF.md Section 3.1).
// Port 5174 so the Admin app (5173) can run beside it. base "./" lets the build run from any static folder.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  server: { host: "127.0.0.1", port: 5174, strictPort: true },
  preview: { host: "127.0.0.1", port: 4174, strictPort: true },
});
