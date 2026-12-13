// Sandbox proxy (runs on the per-connector sandbox origin, like
// https://<hash>.claudemcpcontent.com/mcp_apps on claude.ai).
// It announces itself, receives the view HTML from the host, renders it in an
// inner srcdoc iframe (which inherits this document's origin and CSP), and
// relays JSON-RPC between host and view.
(() => {
  let inner = null;
  const toHost = (m) => window.parent.postMessage(m, "*");
  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source === window.parent) {
      if (m && m.method === "ui/notifications/sandbox-resource-ready") {
        inner = document.createElement("iframe");
        inner.setAttribute("sandbox", m.params.sandbox || "allow-scripts allow-same-origin");
        if (m.params.allow) inner.setAttribute("allow", m.params.allow);
        inner.srcdoc = m.params.html;
        document.body.appendChild(inner);
        return;
      }
      if (inner && inner.contentWindow) inner.contentWindow.postMessage(m, "*");
    } else if (inner && e.source === inner.contentWindow) {
      // Never let the view spoof sandbox-control notifications.
      if (m && typeof m.method === "string" && m.method.startsWith("ui/notifications/sandbox-")) return;
      toHost(m);
    }
  });
  toHost({ jsonrpc: "2.0", method: "ui/notifications/sandbox-proxy-ready", params: {} });
})();
