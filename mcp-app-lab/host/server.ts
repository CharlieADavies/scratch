/**
 * Emulated MCP Apps host ("fake claude.ai") for local experiments.
 *
 *   HOST_ORIGIN     e.g. https://claude.test:4100   host page + /mcp proxy to the MCP server
 *   SANDBOX_PORT    e.g. 4101                       any https://<sub>.claudemcpcontent.test:4101/sandbox
 *
 * Use with Chromium flags: --host-resolver-rules="MAP *.test 127.0.0.1" --ignore-certificate-errors
 * (tests/run-matrix.ts does this). Without TLS env vars it serves plain http
 * on localhost, which is enough for poking around by hand.
 */
import express from "express";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PROFILES, type ProfileName } from "./profiles.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOST_PORT = Number(process.env.HOST_PORT ?? 4100);
const SANDBOX_PORT = Number(process.env.SANDBOX_PORT ?? 4101);
const HOST_ORIGIN = process.env.HOST_ORIGIN ?? `http://localhost:${HOST_PORT}`;
const MCP_UPSTREAM = process.env.MCP_UPSTREAM ?? "http://localhost:3001/mcp";
/** The URL "configured in Claude" for this connector; ui.domain must hash it. */
const CONNECTOR_URL = process.env.CONNECTOR_URL ?? MCP_UPSTREAM;
const SANDBOX_SUFFIX = process.env.SANDBOX_SUFFIX ?? "claudemcpcontent.test";
const tls =
  process.env.TLS_CERT && process.env.TLS_KEY ? { cert: readFileSync(process.env.TLS_CERT), key: readFileSync(process.env.TLS_KEY) } : undefined;
const listen = (app: express.Express, port: number) => (tls ? https.createServer(tls, app) : http.createServer(app)).listen(port);

// ------------------------------------------------------------------ host origin
const host = express();
host.post("/mcp", express.raw({ type: () => true, limit: "8mb" }), async (req, res) => {
  const headers: Record<string, string> = {};
  for (const h of ["content-type", "accept", "mcp-protocol-version", "mcp-session-id"]) {
    const v = req.headers[h];
    if (typeof v === "string") headers[h] = v;
  }
  try {
    const r = await fetch(MCP_UPSTREAM, { method: "POST", headers, body: req.body });
    res.status(r.status);
    r.headers.forEach((v, k) => {
      if (!["content-length", "content-encoding", "transfer-encoding", "connection"].includes(k)) res.setHeader(k, v);
    });
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    res.status(502).json({ error: String(e) });
  }
});
host.get("/config.json", (_req, res) => {
  res.json({ connectorUrl: CONNECTOR_URL, sandboxSuffix: SANDBOX_SUFFIX, sandboxPort: SANDBOX_PORT, scheme: tls ? "https" : "http", profiles: PROFILES });
});
const hostDist = path.join(ROOT, "dist", "host");
host.use(express.static(hostDist));
host.get("/", (_req, res) => {
  if (!existsSync(path.join(hostDist, "index.html"))) return void res.status(500).send("run npm run build first");
  res.sendFile(path.join(hostDist, "index.html"));
});
listen(host, HOST_PORT);

// ------------------------------------------------------------------ sandbox origin(s)
const sandbox = express();
sandbox.get("/sandbox", (req, res) => {
  const profile = PROFILES[(String(req.query.profile ?? "claude") as ProfileName)] ?? PROFILES.claude;
  const list = (k: string) =>
    String(req.query[k] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  if (profile.csp) {
    res.setHeader("Content-Security-Policy", profile.csp({ connect: list("connect-src"), resource: list("resource-src"), hostOrigin: HOST_ORIGIN }));
  }
  res.type("html").send(`<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style></head><body><script src="/sandbox.js"></script></body></html>`);
});
sandbox.get("/sandbox.js", (_req, res) => {
  res.type("text/javascript").send(readFileSync(path.join(ROOT, "host", "sandbox.js"), "utf8"));
});
listen(sandbox, SANDBOX_PORT);

console.log(`emulated host on ${HOST_ORIGIN} (sandbox port ${SANDBOX_PORT}, upstream ${MCP_UPSTREAM}, connector ${CONNECTOR_URL})`);
