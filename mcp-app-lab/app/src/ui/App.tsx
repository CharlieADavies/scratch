import { useCallback, useEffect, useState } from "react";
import { app, bus, hostSupports, state, timeline } from "../bridge";
import { config } from "../config";
import { getDb, type SqliteInfo } from "../db/client";
import { addLocal, listLocal, syncNow, updateLocal, type SyncResult, type SyncTransport } from "../sync";
import { probeStore, runAllProbes, runCode, scriptStore } from "../auto";
import { useStore } from "../store";
import { violations, type ProbeResult } from "../probes";
import type { SandboxKind } from "../sandbox/runner";

type Tab = "todos" | "probe" | "script" | "log";

function useBus(event: string) {
  const [, force] = useState(0);
  useEffect(() => {
    const h = () => force((n) => n + 1);
    bus.addEventListener(event, h);
    return () => bus.removeEventListener(event, h);
  }, [event]);
}

export function App() {
  const [tab, setTab] = useState<Tab>(config.mode === "probe" ? "probe" : config.mode === "script" ? "script" : "todos");
  useBus("connected");
  return (
    <div className="lab">
      <header>
        <strong>mcp-app-lab</strong>
        <span className={`pill ${state.connected ? "ok" : state.connectError ? "bad" : ""}`}>
          {state.connected ? `connected to ${app.getHostVersion()?.name ?? "host"}` : state.connectError ? "not connected" : "connecting…"}
        </span>
        <span className="muted mono">{self.origin}</span>
        <nav>
          {(["todos", "probe", "script", "log"] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </nav>
      </header>
      {tab === "todos" && <Todos />}
      {tab === "probe" && <Probe />}
      {tab === "script" && <Script />}
      {tab === "log" && <Log />}
    </div>
  );
}

// ------------------------------------------------------------------ todos
function Todos() {
  const [info, setInfo] = useState<SqliteInfo>();
  const [error, setError] = useState<string>();
  const [todos, setTodos] = useState<Awaited<ReturnType<typeof listLocal>>>([]);
  const [title, setTitle] = useState("");
  const [transport, setTransport] = useState<SyncTransport>("mcp");
  const [last, setLast] = useState<SyncResult | { error: string }>();

  const refresh = useCallback(async () => setTodos(await listLocal()), []);
  const sync = useCallback(
    async (t: SyncTransport = transport) => {
      if (!state.connected && t === "mcp") return;
      try {
        setLast(await syncNow(t));
      } catch (e: any) {
        setLast({ error: `${t}: ${e?.message ?? e}` });
      }
      await refresh();
    },
    [transport, refresh],
  );

  useEffect(() => {
    getDb()
      .then(async (db) => {
        setInfo(db.info);
        await refresh();
        await sync();
      })
      .catch((e) => setError(String(e?.message ?? e)));
    const iv = setInterval(() => void sync(), 10_000);
    const onResult = () => void sync();
    bus.addEventListener("toolresult", onResult);
    bus.addEventListener("connected", onResult);
    return () => {
      clearInterval(iv);
      bus.removeEventListener("toolresult", onResult);
      bus.removeEventListener("connected", onResult);
    };
  }, [sync, refresh]);

  const mutate = async (fn: () => Promise<void>) => {
    await fn();
    await refresh();
    void sync();
  };
  const add = () => {
    if (title.trim()) void mutate(() => addLocal(title.trim())).then(() => setTitle(""));
  };

  if (error) return <p className="bad">SQLite failed to start: {error}</p>;
  return (
    <section>
      <div className="row muted small">
        {info ? (
          <span data-testid="db-info">
            SQLite {info.sqliteVersion} · vfs <b>{info.vfs}</b> {info.persistent ? "(OPFS, persistent)" : "(memory only)"} · opened {info.opens}× ·{" "}
            {info.role === "owner" ? "this view owns the database" : `shared from view ${info.ownerView}`} · wasm via {info.wasmSource}
          </span>
        ) : (
          "opening SQLite…"
        )}
      </div>
      {/* Not a <form>: without allow-forms in the iframe sandbox, the browser drops
          form submission before the submit event fires, so onSubmit never runs. */}
      <div className="row">
        <input
          data-testid="new-todo"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="What needs doing?"
        />
        <button type="button" onClick={add} disabled={!info}>
          Add
        </button>
      </div>
      <ul className="todos" data-testid="todo-list">
        {todos.map((t) => (
          <li key={t.id} className={t.done ? "done" : ""}>
            <label>
              <input type="checkbox" checked={t.done} onChange={() => void mutate(() => updateLocal(t.id, { done: !t.done }))} />
              <span>{t.title}</span>
            </label>
            {t.dirty && <span className="pill">unsynced</span>}
            <button className="link" onClick={() => void mutate(() => updateLocal(t.id, { deleted: true }))}>
              delete
            </button>
          </li>
        ))}
        {!todos.length && <li className="muted">Nothing yet.</li>}
      </ul>
      <div className="row small">
        Sync via
        <select data-testid="transport" value={transport} onChange={(e) => setTransport(e.target.value as SyncTransport)}>
          <option value="mcp">MCP tools/call (through the host)</option>
          <option value="http-get">HTTP GET, payload in query string</option>
          <option value="http-post">HTTP POST text/plain</option>
        </select>
        <button data-testid="sync" onClick={() => void sync()}>
          Sync now
        </button>
        <span className="muted" data-testid="sync-status">
          {last && ("error" in last ? <span className="bad">{last.error}</span> : `sent ${last.sent}, got ${last.received} in ${last.requests} request(s), ${last.ms}ms`)}
        </span>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ probe
const STATUS_ORDER = ["fail", "warn", "pass", "info", "skip"];

function Probe() {
  const s = useStore(probeStore);
  const counts = s.results.reduce<Record<string, number>>((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {});
  const groups = [...new Set(s.results.map((r) => r.group))];
  return (
    <section>
      <div className="row">
        <button onClick={() => void runAllProbes("manual")} disabled={s.running}>
          {s.running ? "Running…" : "Run probe"}
        </button>
        <span data-testid="probe-summary">
          {STATUS_ORDER.filter((k) => counts[k]).map((k) => (
            <span key={k} className={`pill ${k}`}>
              {counts[k]} {k}
            </span>
          ))}
        </span>
        {s.reported && (
          <span className="small muted" data-testid="probe-reported">
            {"error" in s.reported
              ? `report failed: ${s.reported.error}`
              : `reported #${s.reported.id}${s.reported.resolvedWaitingCall ? " · returned to the waiting lab_probe call" : " · no waiting call (host rendered after result?)"}`}
          </span>
        )}
        {hostSupports("message") && !s.running && s.results.length > 0 && (
          <button
            className="link"
            onClick={() =>
              void app.sendMessage({
                role: "user",
                content: [{ type: "text", text: `Probe results:\n${s.results.map((r) => `${r.status} ${r.id}: ${r.detail.slice(0, 120)}`).join("\n")}`.slice(0, 7900) }],
              })
            }
          >
            Send results to chat
          </button>
        )}
      </div>
      {groups.map((g) => (
        <table key={g} className="probe">
          <caption>{g}</caption>
          <tbody>
            {s.results
              .filter((r) => r.group === g)
              .map((r: ProbeResult) => (
                <tr key={r.id} data-probe={r.id} data-status={r.status}>
                  <td className={`st ${r.status}`}>{r.status}</td>
                  <td>{r.name}</td>
                  <td className="detail">{r.detail}</td>
                  <td className="muted small">{r.ms}ms</td>
                </tr>
              ))}
          </tbody>
        </table>
      ))}
    </section>
  );
}

// ------------------------------------------------------------------ script
function Script() {
  const s = useStore(scriptStore);
  const [code, setCode] = useState(s.code);
  const [sandbox, setSandbox] = useState<SandboxKind>(s.sandbox);
  useEffect(() => setCode(s.code), [s.code]);
  return (
    <section>
      {s.source === "tool-input" && <p className="small muted">Code below came from the model's run_script call.</p>}
      <textarea data-testid="code" value={code} onChange={(e) => setCode(e.target.value)} rows={9} spellCheck={false} />
      <div className="row">
        <select value={sandbox} onChange={(e) => setSandbox(e.target.value as SandboxKind)}>
          <option value="iframe-worker">Worker inside opaque iframe</option>
          <option value="worker">Worker (view origin)</option>
          <option value="iframe">Opaque iframe (main thread)</option>
        </select>
        <button onClick={() => void runCode(code, sandbox)} disabled={s.running}>
          {s.running ? "Running…" : "Run"}
        </button>
        {s.submitted && (
          <span className="small muted" data-testid="script-submitted">
            {"error" in s.submitted ? `submit failed: ${s.submitted.error}` : s.submitted.resolvedWaitingCall ? "result returned to the waiting run_script call" : "result stored (get_script_result)"}
          </span>
        )}
      </div>
      {s.result && (
        <div className={`result ${s.result.ok ? "" : "bad"}`} data-testid="script-result">
          <div className="small muted">
            {s.result.sandbox} · {s.result.ms}ms · {s.result.calls.length} brokered call(s)
          </div>
          <pre>{s.result.ok ? JSON.stringify(s.result.value, null, 2) : s.result.error}</pre>
          {s.result.logs.length > 0 && <pre className="logs">{s.result.logs.join("\n")}</pre>}
          {s.result.calls.length > 0 && (
            <pre className="logs">{s.result.calls.map((c) => `${c.kind}${c.name ? ` ${c.name}` : ""} ${c.ok ? "ok" : "ERR"} ${c.ms}ms`).join("\n")}</pre>
          )}
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ log
function Log() {
  useBus("timeline");
  return (
    <section>
      <h4>Timeline</h4>
      <pre className="logs">{timeline.map((e) => `${String(e.t).padStart(6)}ms ${e.event} ${e.detail === undefined ? "" : JSON.stringify(e.detail)}`).join("\n")}</pre>
      <h4>CSP violations ({violations.length})</h4>
      <pre className="logs">{violations.map((v) => `${v.directive} ← ${v.blocked}`).join("\n") || "none"}</pre>
      <h4>Declared in _meta.ui</h4>
      <pre className="logs">{JSON.stringify(config.declared, null, 2)}</pre>
    </section>
  );
}
