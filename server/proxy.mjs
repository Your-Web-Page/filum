// Filum's proxy: the container puts it in front of the editor, so a deployment
// can ask for a name and a password while the editor itself stays open — the
// desktop app, and any run outside the container, never see it.
//
//   PORT                  the port it listens on (80 in the image)
//   HOST                  the address it listens on (all of them in the image)
//   UPSTREAM              where the editor is (http://filum-editor:80 in the compose file)
//   FILUM_AUTH_USER      with the password below, the name and password every
//   FILUM_AUTH_PASSWORD  request needs before it reaches the editor; neither set,
//                        everything passes through (the health check always does)
//
// It only checks the header and passes the request on, so the editor answers as
// it would: opening, saving and settings work exactly as they do without it.
import { createServer, request } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.PORT || 80);
const HOST = process.env.HOST || "0.0.0.0";
const UPSTREAM = new URL(process.env.UPSTREAM || "http://127.0.0.1:80");

const AUTH_USER = process.env.FILUM_AUTH_USER || "";
const AUTH_PASSWORD = process.env.FILUM_AUTH_PASSWORD || "";
// half of one stops the proxy rather than leaving it open by accident
if (!!AUTH_USER !== !!AUTH_PASSWORD) {
  console.error("Filum: set both FILUM_AUTH_USER and FILUM_AUTH_PASSWORD, or neither");
  process.exit(1);
}

/** Whether a and b are the same, in a time that does not say where they differ. */
const same = (a, b) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

/** Whether the request carries the name and password (`Authorization: Basic …`). */
function authorized(req) {
  if (!AUTH_USER) return true;
  const header = req.headers.authorization || "";
  if (!/^basic\s+/i.test(header)) return false;
  const decoded = Buffer.from(header.split(/\s+/)[1] || "", "base64").toString("utf8");
  const at = decoded.indexOf(":");
  if (at < 0) return false;
  return same(decoded.slice(0, at), AUTH_USER) && same(decoded.slice(at + 1), AUTH_PASSWORD);
}

// what a proxy does not pass on: these are about this hop, not the one past it
const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"]);

/** The headers to pass on, without the ones about this hop. */
function pass(from) {
  const out = {};
  for (const [name, value] of Object.entries(from)) if (!HOP.has(name)) out[name] = value;
  return out;
}

/** The headers for the editor: its address, and where the request came from. */
function toEditor(req) {
  const out = pass(req.headers);
  out.host = UPSTREAM.host;
  const client = req.socket.remoteAddress || "";
  out["x-forwarded-for"] = out["x-forwarded-for"] ? `${out["x-forwarded-for"]}, ${client}` : client;
  if (!out["x-forwarded-proto"]) out["x-forwarded-proto"] = "http";
  return out;
}

const server = createServer((req, res) => {
  const path = req.url || "/";
  // the health check is the one thing that answers without it (compose asks it)
  const open = path === "/api/health" || path.startsWith("/api/health?");
  if (!open && !authorized(req)) {
    res.writeHead(401, {
      "WWW-Authenticate": 'Basic realm="Filum", charset="UTF-8"',
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end("Filum needs a name and a password.\n");
    return;
  }

  const editor = request(
    {
      protocol: UPSTREAM.protocol,
      hostname: UPSTREAM.hostname,
      port: UPSTREAM.port || 80,
      method: req.method,
      path: UPSTREAM.pathname.replace(/\/$/, "") + path,
      headers: toEditor(req),
    },
    (answer) => {
      res.writeHead(answer.statusCode || 502, pass(answer.headers));
      answer.pipe(res);
    },
  );
  editor.on("error", (e) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end(`Filum is not answering: ${e.message}\n`);
  });
  // the body goes on as it arrives: a save of a large design is not held here
  req.pipe(editor);
});

server.listen(PORT, HOST, () => {
  console.log(`Filum's proxy is on http://${HOST}:${PORT} → ${UPSTREAM.href}`);
  if (AUTH_USER) console.log(`Filum asks for the name and password in FILUM_AUTH_USER (${AUTH_USER})`);
  else console.log("Filum is open: FILUM_AUTH_USER and FILUM_AUTH_PASSWORD are not set");
});

// the platform's stop: finish what is being passed on, then go
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    console.log(`${signal}: stopping`);
    server.close(() => process.exit(0));
  });
