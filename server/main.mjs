// Filum's web server: the built editor, and one folder that keeps your designs
// and settings when the image is updated or rebuilt. No dependencies and no
// database — the files in DATA_DIR are the storage.
//
//   PORT      the port it listens on (80 in the image)
//   HOST      the address it listens on (all of them in the image)
//   DATA_DIR  designs/ and settings.json (see docker-compose.yml; /data in the image)
//   FILUM_AUTH_USER      with the password below, a name and password to open
//   FILUM_AUTH_PASSWORD  the editor at all; neither set, it is open
//
// The editor saves through it when the page is served by it (ui/src/lib/platform),
// and keeps its settings there too (ui/src/lib/serverSettings).
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "ui", "dist");
const DATA = resolve(process.env.DATA_DIR || "/data");
const DESIGNS = join(DATA, "designs");
const SETTINGS = join(DATA, "settings.json");
const PORT = Number(process.env.PORT || 80);
const HOST = process.env.HOST || "0.0.0.0";

// A name and a password, when both are set: every request needs them (the
// editor, its files and its settings), so the editor can face the internet
// without being open to everyone.
const AUTH_USER = process.env.FILUM_AUTH_USER || "";
const AUTH_PASSWORD = process.env.FILUM_AUTH_PASSWORD || "";
// half of one stops the server rather than leaving it open by accident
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

// What the editor opens and saves: designs, machine files, pictures to
// digitize, fonts and thread lists, and the files it exports.
const EXT = new Set([
  "filum",
  "svg",
  "json",
  "dst",
  "pes",
  "pec",
  "jef",
  "exp",
  "vp3",
  "xxx",
  "u01",
  "u00",
  "u02",
  "tbf",
  "sew",
  "hus",
  "shv",
  "pcs",
  "pcd",
  "pcq",
  "pcm",
  "ksm",
  "max",
  "spx",
  "phb",
  "phc",
  "jpx",
  "dsb",
  "dsz",
  "zxy",
  "tap",
  "dat",
  "stx",
  "emd",
  "exy",
  "e00",
  "e01",
  "e02",
  "fxy",
  "f00",
  "f01",
  "f02",
  "zhs",
  "10o",
  "100",
  "bro",
  "gt",
  "inb",
  "mit",
  "new",
  "stc",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "bmp",
  "gif",
  "ttf",
  "otf",
  "gpl",
  "txt",
  "col",
  "edr",
  "inf",
  "zip",
  "mp4",
  "webm",
]);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".txt": "text/plain; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

// a design with reference pictures can be large; the settings are small
const FILE_LIMIT = 256 * 1024 * 1024;
const SETTINGS_LIMIT = 16 * 1024 * 1024;

/** A name the folder accepts: no path in it, no dot at the front, a known extension. */
function nameOk(name) {
  return (
    name.length <= 120 &&
    name[0] !== "." &&
    name.trim() === name &&
    !/[\\/:*?"<>|\u0000-\u001f]/.test(name) &&
    EXT.has(extname(name).slice(1).toLowerCase())
  );
}

/**
 * The two headers the on-device AI models need for their threads: without them
 * browsers run them on a single thread (ui/src/lib/ml.ts). The dev server and
 * the desktop app send the same two (ui/vite.config.ts, src-tauri/tauri.conf.json).
 */
const headers = (extra = {}) => ({
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  ...extra,
});

function json(res, code, body) {
  res.writeHead(code, headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }));
  res.end(JSON.stringify(body));
}

/** The request's body, up to `limit`. */
function body(req, limit) {
  return new Promise((done, fail) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        fail(new Error("that file is too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => done(Buffer.concat(chunks)));
    req.on("error", fail);
  });
}

/**
 * Written under a temporary name first and then put in its place: a save cut
 * off by a crash or a full disk leaves the old file whole (src-tauri/src/safe_write.rs
 * does the same on the desktop).
 */
async function writeAtomic(file, bytes) {
  const temp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(temp, bytes);
  await rename(temp, file);
}

/** The files in the folder, newest first. */
async function listDesigns() {
  const out = [];
  for (const e of await readdir(DESIGNS, { withFileTypes: true }).catch(() => [])) {
    if (!e.isFile() || !nameOk(e.name)) continue;
    const s = await stat(join(DESIGNS, e.name)).catch(() => null);
    if (s) out.push({ name: e.name, size: s.size, modified: s.mtimeMs });
  }
  return out.sort((a, b) => b.modified - a.modified);
}

async function readSettings() {
  try {
    const s = JSON.parse(await readFile(SETTINGS, "utf8"));
    return s && typeof s === "object" && !Array.isArray(s) ? s : null;
  } catch {
    return null;
  }
}

async function api(req, res, url) {
  let parts;
  try {
    parts = url.pathname
      .slice("/api/".length)
      .split("/")
      .filter(Boolean)
      .map(decodeURIComponent);
  } catch {
    return json(res, 400, { error: "that address is not one I can read" });
  }
  const [head, ...rest] = parts;

  if (head === "health" && req.method === "GET") return json(res, 200, { filum: true });

  if (head === "files") {
    if (!rest.length && req.method === "GET") return json(res, 200, { files: await listDesigns() });
    const name = rest.join("/");
    if (rest.length !== 1 || !nameOk(name)) return json(res, 400, { error: "the folder does not take that name" });
    const file = join(DESIGNS, name);
    if (req.method === "GET") {
      const bytes = await readFile(file).catch(() => null);
      if (!bytes) return json(res, 404, { error: "there is no such file in the folder" });
      res.writeHead(
        200,
        headers({
          "Content-Type": MIME[extname(name).toLowerCase()] || "application/octet-stream",
          "Content-Length": bytes.length,
          "Cache-Control": "no-store",
        }),
      );
      return res.end(bytes);
    }
    if (req.method === "PUT") {
      await writeAtomic(file, await body(req, FILE_LIMIT));
      return json(res, 200, { name });
    }
    if (req.method === "DELETE") {
      await unlink(file).catch(() => {});
      return json(res, 200, { name });
    }
    return json(res, 405, { error: "that is not something I can do with a file" });
  }

  if (head === "settings") {
    if (req.method === "GET") return json(res, 200, { settings: await readSettings() });
    if (req.method === "PUT") {
      let settings;
      try {
        settings = JSON.parse((await body(req, SETTINGS_LIMIT)).toString("utf8"));
      } catch {
        return json(res, 400, { error: "the settings have to be JSON" });
      }
      if (!settings || typeof settings !== "object" || Array.isArray(settings)) return json(res, 400, { error: "the settings have to be an object" });
      // the editor's localStorage: a name and what it holds
      const out = {};
      for (const [k, v] of Object.entries(settings))
        if (typeof v === "string" && k.length <= 200 && v.length <= 4 * 1024 * 1024) out[k] = v;
      await writeAtomic(SETTINGS, Buffer.from(JSON.stringify(out)));
      return json(res, 200, { ok: true, keys: Object.keys(out).length });
    }
    return json(res, 405, { error: "that is not something I can do with the settings" });
  }

  return json(res, 404, { error: "there is no such endpoint" });
}

function send(res, file, rel) {
  // the build's hashed files never change under the same name
  const cache = rel.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
  res.writeHead(
    200,
    headers({ "Content-Type": MIME[extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": cache }),
  );
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res);
}

/** The editor's files; a path with no file is the editor itself (it is one page). */
async function files(res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return json(res, 400, { error: "that address is not one I can read" });
  }
  const file = resolve(WEB, `.${rel}`);
  const inside = file === WEB || file.startsWith(WEB + sep);
  const found = inside ? await stat(file).catch(() => null) : null;
  if (found?.isFile()) return send(res, file, rel);
  if (!extname(rel)) return send(res, join(WEB, "index.html"), "/index.html");
  return json(res, 404, { error: "there is no such file" });
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://localhost");
    // the health check is the one thing that answers without it (compose asks it)
    if (url.pathname !== "/api/health" && !authorized(req)) {
      res.writeHead(
        401,
        headers({
          "WWW-Authenticate": 'Basic realm="Filum", charset="UTF-8"',
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        }),
      );
      res.end("Filum needs a name and a password.\n");
      return;
    }
    if (url.pathname.startsWith("/api/")) await api(req, res, url);
    else if (req.method === "GET" || req.method === "HEAD") await files(res, url.pathname);
    else json(res, 405, { error: "that is not something I can do here" });
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: String(e?.message ?? e) });
    else res.destroy();
  }
});

await mkdir(DESIGNS, { recursive: true });
server.listen(PORT, HOST, () => {
  console.log(`Filum is on http://${HOST}:${PORT} — your designs and settings are in ${DATA}`);
  if (AUTH_USER) console.log(`Filum asks for the name and password in FILUM_AUTH_USER (${AUTH_USER})`);
});

// the platform's stop: finish what is being written, then go
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    console.log(`${signal}: stopping`);
    server.close(() => process.exit(0));
  });
