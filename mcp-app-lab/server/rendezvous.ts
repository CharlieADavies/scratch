/**
 * Rendezvous between a model-facing tool call that is still in flight and the
 * view (iframe) that the host renders for it.
 *
 * The trick: the server does not answer `run_script` / `lab_probe` straight
 * away. It waits until the view, which received the same arguments through
 * `ui/notifications/tool-input`, calls an app-only tool with its result. Then
 * the original tool call returns that result to the model, as an ordinary
 * tool result.
 *
 * This works only if the host renders the view while the tool call is still
 * executing (the spec allows it; whether a given host does it is exactly
 * what the probe measures). Otherwise the wait times out and the model is told
 * to fetch the result later.
 *
 * State is process-global, not per MCP session, because hosts may proxy the
 * view's tools/call over a different session than the model's tool call.
 */
type Waiter = (value: unknown) => void;

const waiters = new Map<string, Set<Waiter>>();
const results = new Map<string, { value: unknown; at: number }>();
const started = new Map<string, number>();

export function markStarted(key: string) {
  started.set(key, Date.now());
}

export function startedAt(key: string) {
  return started.get(key);
}

export function submit(key: string, value: unknown) {
  results.set(key, { value, at: Date.now() });
  const set = waiters.get(key);
  waiters.delete(key);
  if (!set?.size) return false; // nobody is waiting (any earlier waits timed out)
  for (const w of set) w(value);
  return true;
}

export function peek(key: string) {
  return results.get(key);
}

/** Resolves with the submitted value, or `undefined` after `ms`. */
export function waitFor(key: string, ms: number, { acceptExisting = false } = {}): Promise<unknown | undefined> {
  if (acceptExisting && results.has(key)) return Promise.resolve(results.get(key)!.value);
  if (ms <= 0) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let set = waiters.get(key);
    if (!set) waiters.set(key, (set = new Set()));
    const w: Waiter = (v) => {
      clearTimeout(timer);
      resolve(v);
    };
    set.add(w);
    const timer = setTimeout(() => {
      set!.delete(w);
      if (!set!.size && waiters.get(key) === set) waiters.delete(key);
      resolve(undefined);
    }, ms);
  });
}
