import express, { type Request, type Response, type NextFunction } from "express";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as store from "./db.js";
import { ROOT } from "./config.js";

/**
 * A deliberately "preflight-hostile" HTTP API, standing in for a backend you
 * do not control (or a CDN / serverless function that never answers OPTIONS).
 *
 * - OPTIONS always gets 405 with no CORS headers, so any request the browser
 *   preflights fails. Every OPTIONS is logged, so the probe can prove which
 *   request shapes triggered a preflight (the page itself cannot see it).
 * - Every other response carries `Access-Control-Allow-Origin: *`, which is
 *   all a CORS "simple request" needs.
 */
export function apiRouter() {
  const r = express.Router();

  r.use((req: Request, res: Response, next: NextFunction) => {
    const probe = typeof req.query.probe === "string" ? req.query.probe : undefined;
    const h = req.headers;
    store.logHttp({
      method: req.method,
      path: req.path,
      probe,
      url_length: req.originalUrl.length,
      origin: h.origin,
      headers: pick(h, [
        "origin",
        "referer",
        "sec-fetch-site",
        "sec-fetch-mode",
        "sec-fetch-dest",
        "content-type",
        "accept",
        "authorization",
        "x-lab-custom",
        "access-control-request-method",
        "access-control-request-headers",
        "cookie",
      ]),
    });
    if (req.method === "OPTIONS") {
      res.status(405).type("text/plain").send("This API does not answer preflights.");
      return;
    }
    if (req.query.cred === "1" && h.origin) {
      res.setHeader("Access-Control-Allow-Origin", h.origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
    } else {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }
    res.setHeader("Access-Control-Expose-Headers", "X-Lab-Seen-Origin");
    res.setHeader("X-Lab-Seen-Origin", h.origin ?? "(none)");
    next();
  });

  // Bodies of simple POSTs arrive as text/plain, form-urlencoded or multipart.
  r.use(express.text({ type: () => true, limit: "2mb" }));

  const seen = (req: Request) => ({
    method: req.method,
    urlLength: req.originalUrl.length,
    origin: req.headers.origin ?? null,
    referer: req.headers.referer ?? null,
    secFetchSite: req.headers["sec-fetch-site"] ?? null,
    secFetchMode: req.headers["sec-fetch-mode"] ?? null,
    contentType: req.headers["content-type"] ?? null,
    cookie: req.headers.cookie ?? null,
  });

  r.all("/echo", (req, res) => {
    let q: unknown = undefined;
    if (typeof req.query.q === "string") q = decodeQ(req.query.q);
    let body: unknown = typeof req.body === "string" && req.body.length ? req.body : undefined;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        /* leave as text */
      }
    }
    res.json({ seen: seen(req), q, body, queryKeys: Object.keys(req.query) });
  });

  // RPC-over-GET: the whole sync payload rides in the query string.
  r.get("/todos/sync", (req, res) => {
    const payload = decodeQ(String(req.query.q ?? "")) as { since?: number; changes?: store.Todo[] } | undefined;
    if (!payload) return void res.status(400).json({ error: "q must be base64url(JSON)" });
    res.json(store.sync(Number(payload.since ?? 0), payload.changes ?? []));
  });
  // ...and the text/plain POST variant (also preflight-free).
  r.post("/todos/sync", (req, res) => {
    let payload: any;
    try {
      payload = JSON.parse(String(req.body));
    } catch {
      return void res.status(400).json({ error: "body must be JSON (sent as text/plain)" });
    }
    res.json(store.sync(Number(payload.since ?? 0), payload.changes ?? []));
  });

  r.get("/todos", (_req, res) => {
    res.json({ todos: store.listTodos() });
  });

  r.get("/sse", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    let n = 0;
    const timer = setInterval(() => {
      n++;
      res.write(`data: ${JSON.stringify({ n, origin: req.headers.origin ?? null })}\n\n`);
      if (n >= 3) {
        clearInterval(timer);
        res.end();
      }
    }, 50);
    req.on("close", () => clearInterval(timer));
  });

  r.get("/http-log", (req, res) => {
    res.json({ entries: store.httpLogFor(String(req.query.prefix ?? "")) });
  });

  return r;
}

export function assetsRouter() {
  const r = express.Router();
  const wasmPath = path.join(ROOT, "node_modules", "@sqlite.org", "sqlite-wasm", "dist", "sqlite3.wasm");
  r.get("/sqlite3.wasm", (_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.type("application/wasm").send(readFileSync(wasmPath));
  });
  r.get("/hello-worker.js", (_req, res) => {
    // For the "worker script from resourceDomains" probe. Browsers refuse
    // cross-origin worker URLs regardless of CSP; this proves it.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.type("text/javascript").send("postMessage('hello from cross-origin worker script')");
  });
  return r;
}

export function decodeQ(q: string): unknown {
  try {
    const b64 = q.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
  } catch {
    return undefined;
  }
}

function pick(h: Record<string, unknown>, keys: string[]) {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (h[k] !== undefined) out[k] = k === "authorization" || k === "cookie" ? "(present)" : h[k];
  return out;
}
