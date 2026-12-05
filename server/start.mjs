// The image's entry point: Payload CMS first, then the editor server in front.
// Both run in this container; Payload is reachable only on the loopback port
// and the editor proxies /admin, /payload and /_next to it, so the public URL
// is one origin (plain HTTP locally, HTTPS behind Dokploy).

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const PORT = process.env.CMS_PORT || "3001";
const URL = (process.env.CMS_URL || `http://127.0.0.1:${PORT}`).replace(/\/+$/, "");
// The editor proxy in this same process must use the same address as the CMS.
process.env.CMS_URL = URL;
// cwd for the CMS is its own folder, so resolve the entry before changing it
const CMS_DIR = resolve(process.env.CMS_DIR || "cms");
const ENTRY = resolve(process.env.CMS_ENTRY || `${CMS_DIR}/server.js`);

if (process.env.CMS_DISABLE === "true") {
  await import("./main.mjs");
} else {
  const secret = process.env.PAYLOAD_SECRET || "";
  if (secret.length < 32 || /change-me|development-only|build-only|build-time|ci-only|replace-with|32-chars|example/i.test(secret)) {
    console.error("Yes Cloud needs PAYLOAD_SECRET: use a long random value (openssl rand -base64 32), not the example.");
    process.exit(1);
  }
  if (!existsSync(ENTRY)) {
    console.error(`Yes Cloud: ${ENTRY} is missing. Build cms/ before starting the image.`);
    process.exit(1);
  }
  const cms = spawn(process.execPath, [ENTRY], {
    cwd: CMS_DIR,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT,
      HOSTNAME: "127.0.0.1",
      CMS_URL: URL,
    },
    stdio: "inherit",
  });
  cms.on("error", (e) => {
    console.error(`Yes Cloud could not start: ${e.message}`);
    process.exit(1);
  });
  let stopping = false;
  cms.on("exit", (code, signal) => {
    if (stopping) return;
    if (signal) console.error(`Yes Cloud stopped (${signal}); stopping the editor too`);
    else if (code) console.error(`Yes Cloud exited with ${code}; stopping the editor too`);
    process.exit(code || (signal ? 1 : 0));
  });

  // wait for Payload to answer before the public server takes traffic
  const deadline = Date.now() + 90_000;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${URL}/payload`, { redirect: "manual", signal: AbortSignal.timeout(2000) });
      // a 5xx is the CMS still starting (or its database failing), not readiness
      if (r.status < 500) {
        ready = true;
        break;
      }
    } catch {
      // not listening yet: try again below
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) {
    console.error("Yes Cloud did not answer in 90 seconds; starting the editor anyway so its logs are visible");
  }

  const stop = () => {
    stopping = true;
    if (!cms.killed) cms.kill("SIGTERM");
  };
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, stop);
  await import("./main.mjs");
}
