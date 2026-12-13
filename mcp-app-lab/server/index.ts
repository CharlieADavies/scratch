import express from "express";
import http from "node:http";
import https from "node:https";
import { readFileSync } from "node:fs";
import { WebSocketServer } from "ws";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import { createMcpServer, serverInfo } from "./mcp.js";
import { apiRouter, assetsRouter } from "./api.js";
import * as store from "./db.js";
import { PORT } from "./config.js";

const app = express();

// Stateless Streamable HTTP: a fresh McpServer + transport per request. All
// lab state (todos, probe reports, pending script runs) lives in SQLite or in
// process-global maps, so it does not matter which session a call arrives on.
app.post("/mcp", express.json({ limit: "4mb" }), async (req, res) => {
  const server = createMcpServer();
  const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error("mcp error", e);
    if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: String(e) }, id: null });
  }
});
app.all("/mcp", (_req, res) => {
  res.status(405).setHeader("Allow", "POST").send("Method not allowed (stateless server)");
});

app.use("/api", apiRouter());
app.use("/assets", assetsRouter());

app.get("/healthz", (_req, res) => {
  res.json({ ok: true, ...serverInfo });
});

// Human-readable view of what views reported (handy after trying it in claude.ai).
app.get("/results", (_req, res) => {
  const reports = store.listProbeReports(10);
  const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  res.type("html").send(`<!doctype html><meta charset=utf-8><title>mcp-app-lab results</title>
<style>body{font:14px system-ui;margin:2rem}td,th{border-bottom:1px solid #ddd;padding:4px 8px;text-align:left;vertical-align:top}
.pass{color:#0a7c2f}.fail{color:#b3261e}.warn{color:#9a6700}.info{color:#555}</style>
<h1>Probe reports</h1>
${reports
  .map(
    (r) => `<h2>#${r.id} ${esc(new Date(r.created_at).toISOString())} ${esc(r.label)}</h2>
<p><code>${esc(r.origin)}</code><br><small>${esc(r.user_agent)}</small></p>
<table><tr><th>group</th><th>probe</th><th>status</th><th>detail</th></tr>
${(r.payload.results ?? [])
  .map((x: any) => `<tr><td>${esc(x.group)}</td><td>${esc(x.name)}</td><td class=${esc(x.status)}>${esc(x.status)}</td><td>${esc(x.detail)}</td></tr>`)
  .join("")}</table>`,
  )
  .join("")}`);
});

// HTTPS when TLS_CERT/TLS_KEY are set (the emulated-host tests use it, because
// claude.ai's CSP has upgrade-insecure-requests and drops non-https domains).
const httpServer =
  process.env.TLS_CERT && process.env.TLS_KEY
    ? https.createServer({ cert: readFileSync(process.env.TLS_CERT), key: readFileSync(process.env.TLS_KEY) }, app)
    : http.createServer(app);

// WebSocket echo, to check CSP connect-src for ws(s):// and what Origin arrives.
const wss = new WebSocketServer({ server: httpServer, path: "/ws" });
wss.on("connection", (socket, req) => {
  store.logHttp({ method: "WS", path: "/ws", probe: new URL(req.url ?? "/", "http://x").searchParams.get("probe") ?? undefined, url_length: (req.url ?? "").length, origin: req.headers.origin, headers: { origin: req.headers.origin } });
  socket.send(JSON.stringify({ hello: true, origin: req.headers.origin ?? null }));
  socket.on("message", (m) => socket.send(String(m)));
});

httpServer.listen(PORT, () => {
  console.log(`mcp-app-lab server on :${PORT}`);
  console.log(JSON.stringify(serverInfo, null, 2));
});
