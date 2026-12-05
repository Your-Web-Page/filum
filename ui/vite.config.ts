import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Cross-origin isolation lets the on-device AI models use threads
// (SharedArrayBuffer); the Tauri app sends the same headers.
const isolation = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };

// The dev server has no /api of its own. Run Yes's server beside it
// (PORT=8787 AI_API_KEY=… node server/main.mjs) and the page's API calls go
// there, as they do in the container — the AI's key stays on the server.
// YES_API points this at another port. The host is passed through unchanged,
// which is what lets the server's same-origin check accept the page.
const api = process.env.YES_API || "http://127.0.0.1:8787";
// Payload CMS (cms/) runs on 3001 in development. The container's front door
// proxies these same paths, so the page uses one origin either way.
const cms = process.env.YES_CMS || "http://127.0.0.1:3001";
const proxy = {
  "/api": { target: api },
  "/payload": { target: cms },
  "/admin": { target: cms },
  "/_next": { target: cms },
};

// Shared by the browser build and the Tauri shells (desktop + mobile).
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: process.env.TAURI_DEV_HOST || false, headers: isolation, proxy },
  preview: { headers: isolation, proxy },
  worker: { format: "es" },
  build: { target: "es2022", sourcemap: true },
  envPrefix: ["VITE_", "TAURI_ENV_"],
});
