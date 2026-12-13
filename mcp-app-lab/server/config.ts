import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const PORT = Number(process.env.PORT ?? 3001);

/**
 * Public base URL of this server. Locally this is http://localhost:3001.
 * When exposed to claude.ai through a tunnel, set PUBLIC_BASE_URL to the
 * tunnel's https origin (e.g. https://abc.trycloudflare.com).
 */
export const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL ?? `http://localhost:${PORT}`).replace(/\/$/, "");

/** The exact connector URL configured in Claude. ui.domain is a hash of this string. */
export const MCP_URL = process.env.MCP_URL ?? `${PUBLIC_BASE_URL}/mcp`;

/**
 * claude.ai's documented ui.domain format: first 32 hex chars of
 * sha256(connector URL) + ".claudemcpcontent.com". Setting it pins the view's
 * origin, which is what makes OPFS/localStorage survive across conversations.
 */
export const UI_DOMAIN =
  process.env.SET_UI_DOMAIN === "0"
    ? undefined
    : `${createHash("sha256").update(MCP_URL).digest("hex").slice(0, 32)}.claudemcpcontent.com`;

/** Origins the view may fetch()/WebSocket to (CSP connect-src). */
export const CONNECT_DOMAINS = [
  PUBLIC_BASE_URL,
  PUBLIC_BASE_URL.replace(/^http/, "ws"),
  // Deliberately NOT declared: used by the probe to show undeclared origins are blocked.
];

/** Origins the view may load scripts/styles/images/workers from. */
export const RESOURCE_DOMAINS = [PUBLIC_BASE_URL];

export const DB_PATH = process.env.DB_PATH ?? path.join(ROOT, "data", "lab.sqlite");
