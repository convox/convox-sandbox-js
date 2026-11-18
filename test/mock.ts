export interface Recorded {
  method: string;
  url: URL;
  headers: Headers;
  body: string;
}

type Reply = Response | (() => Response);

/** A fetch that answers from a route table, keyed "METHOD /path", and records every request. */
export function mockFetch(routes: Record<string, Reply | Reply[]>): { fetch: typeof fetch; calls: Recorded[] } {
  const calls: Recorded[] = [];
  const queues = new Map<string, Reply[]>();
  for (const [k, v] of Object.entries(routes)) queues.set(k, Array.isArray(v) ? [...v] : [v]);
  const fn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    let body = "";
    if (typeof init?.body === "string") body = init.body;
    else if (init?.body instanceof Uint8Array) body = new TextDecoder().decode(init.body);
    calls.push({ method, url, headers: new Headers(init?.headers), body });
    const q = queues.get(`${method} ${url.pathname}`);
    if (!q || q.length === 0) return new Response(`no route for ${method} ${url.pathname}`, { status: 599 });
    const next = q.length > 1 ? q.shift()! : q[0]!;
    return typeof next === "function" ? next() : next.clone();
  };
  return { fetch: fn as typeof fetch, calls };
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}): () => Response {
  return () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

export function ndjson(...events: unknown[]): () => Response {
  return () =>
    new Response(events.map((e) => JSON.stringify(e) + "\n").join(""), {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson" },
    });
}

export const SID = "8b1f0c8e-2a6e-4f7d-9d2b-0d9a2f1c3e4a";
export const SB = `/apis/v1/sandboxes/${SID}`;

export function sandboxJson(state = "started", over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: SID,
    name: "agent",
    state,
    desired_state: "started",
    target: "m-1",
    target_kind: "machine",
    image: "public.ecr.aws/convox/sandbox:python-3.12-0.1.0",
    cpu: 1,
    memory: 1,
    disk: 3,
    gpu: 0,
    labels: {},
    public: false,
    auto_stop_interval: 15,
    auto_archive_interval: 10080,
    auto_delete_interval: -1,
    ttl_minutes: 0,
    recoverable: false,
    created_at: "2026-11-06T10:00:00Z",
    last_activity_at: "2026-11-06T10:00:00Z",
    ...over,
  };
}
