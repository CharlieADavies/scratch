// Carries HTTP requests and responses between the page and the worker as messages. Each request
// brings a port for its response, so responses need no ids to be told apart.

type RequestMessage = { url: string; method: string; headers: [string, string][]; body: string };
type ResponseMessage = { status: number; headers: [string, string][]; body: string };

/** In the page: a `fetch` that is answered by `worker` instead of the network. */
export function workerFetch(worker: Worker) {
  // Without this, requests to a worker that failed to load would never settle.
  const crashed = new Promise<never>((_, reject) => {
    worker.addEventListener("error", (event) => reject(new Error(event.message || "The worker could not be started")));
  });
  crashed.catch(() => {});

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const message: RequestMessage = {
      url: request.url,
      method: request.method,
      headers: [...request.headers],
      body: await request.text(),
    };
    const answered = new Promise<ResponseMessage>((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data }: MessageEvent<ResponseMessage>) => {
        port1.close();
        resolve(data);
      };
      worker.postMessage(message, [port2]);
    });
    const { body, ...head } = await Promise.race([answered, crashed]);
    return new Response(body, head);
  };
}

/** In the worker: answers the page's requests with `handle`. */
export function serveMessages(handle: (request: Request) => Promise<Response>) {
  addEventListener("message", async ({ data, ports: [port] }: MessageEvent<RequestMessage>) => {
    const { url, body, ...init } = data;
    const response = await handle(new Request(url, body ? { ...init, body } : init)).catch(
      (error: unknown) => new Response(error instanceof Error ? error.message : String(error), { status: 503 }),
    );
    const message: ResponseMessage = {
      status: response.status,
      headers: [...response.headers],
      body: await response.text(),
    };
    port?.postMessage(message);
  });
}
