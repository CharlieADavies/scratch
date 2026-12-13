/**
 * Sandbox profiles for the emulated host. Each one is a CSP (applied as an HTTP
 * header on the sandbox proxy document; the view's srcdoc iframe inherits it)
 * plus the sandbox flags for the view's iframe.
 */
export type ProfileName = "claude" | "spec" | "opaque" | "open";

export interface Profile {
  name: ProfileName;
  description: string;
  /** sandbox attribute of the inner (view) iframe */
  innerSandbox: string;
  csp?: (d: { connect: string[]; resource: string[]; hostOrigin: string }) => string;
}

const httpsOnly = (xs: string[]) => xs.filter((x) => /^(https|wss):\/\//.test(x));

/**
 * The policy users have captured inside claude.ai MCP App views
 * (anthropics/claude-ai-mcp#40, securitypolicyviolation.originalPolicy, 2026),
 * with connectDomains/resourceDomains appended the way Anthropic said they are
 * (non-https entries dropped). frameDomains is not honoured on claude.ai.
 */
const claudeCsp = ({ connect, resource, hostOrigin }: { connect: string[]; resource: string[]; hostOrigin: string }) => {
  const r = httpsOnly(resource).join(" ");
  const c = httpsOnly(connect).join(" ");
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data: https://assets.claude.ai ${r}`,
    `style-src 'self' 'unsafe-inline' https://assets.claude.ai ${r}`,
    `img-src 'self' data: blob: https://assets.claude.ai ${r}`,
    `connect-src 'self' ${c}`,
    `font-src 'self' https://assets.claude.ai ${r}`,
    `media-src 'self' blob: data: https://assets.claude.ai ${r}`,
    `worker-src 'self' blob: https://assets.claude.ai ${r}`,
    "frame-src 'self' blob: data:",
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors 'self' ${hostOrigin}`,
    "form-action 'self'",
    "upgrade-insecure-requests",
    "block-all-mixed-content",
  ]
    .map((s) => s.trim())
    .join("; ");
};

export const PROFILES: Record<ProfileName, Profile> = {
  claude: {
    name: "claude",
    description: "claude.ai as observed: unsafe-eval, blob: workers, frame-src 'self' blob: data:, declared https domains only; allow-scripts allow-same-origin",
    innerSandbox: "allow-scripts allow-same-origin",
    csp: claudeCsp,
  },
  spec: {
    name: "spec",
    description: "MCP Apps spec default policy plus declared domains (no unsafe-eval, no worker-src, frame-src 'none'), as a strict spec-following host would apply",
    innerSandbox: "allow-scripts allow-same-origin",
    csp: ({ connect, resource }) =>
      [
        "default-src 'none'",
        `script-src 'self' 'unsafe-inline' ${resource.join(" ")}`,
        `style-src 'self' 'unsafe-inline' ${resource.join(" ")}`,
        `img-src 'self' data: ${resource.join(" ")}`,
        `font-src 'self' ${resource.join(" ")}`,
        `media-src 'self' data: ${resource.join(" ")}`,
        `connect-src 'self' ${connect.join(" ")}`,
        "frame-src 'none'",
        "base-uri 'self'",
        "object-src 'none'",
      ].join("; "),
  },
  opaque: {
    name: "opaque",
    description: "claude.ai's CSP, but the view iframe lacks allow-same-origin (opaque origin), as some hosts do",
    innerSandbox: "allow-scripts",
    csp: claudeCsp,
  },
  open: {
    name: "open",
    description: "no CSP at all, allow-scripts allow-same-origin: the browser's own limits for a cross-site iframe",
    innerSandbox: "allow-scripts allow-same-origin",
  },
};
