import type { ResolvedConfig } from "./config.js";
import { ConvoxAPIError, ConvoxConnectionError, ConvoxTimeoutError, errorForStatus } from "./errors.js";

export const RETRY_STATUSES = new Set([429, 502, 503, 504]);

// A retryable status that carries one of the Console's error codes is retried only for these. Every other code
// is a request that failed for good, and some leave something behind that a second attempt would hit. No code
// at all means a proxy answered.
export const RETRY_CODES = new Set(["", "rate_limited", "volume_busy", "agent_unavailable"]);

// The first attempt is still running on the server. The same Idempotency-Key gets its result once it ends.
const IN_PROGRESS_CODE = "idempotency_in_progress";

export interface RequestOptions {
  params?: Record<string, string | undefined>;
  json?: unknown;
  body?: Uint8Array | string;
  headers?: Record<string, string>;
  /** Retry on network errors, 429 and proxy 5xx. Only for idempotent requests or ones with a reused Idempotency-Key. */
  retry?: boolean;
  /** Seconds; overrides the configured request timeout. 0 means none. */
  timeout?: number;
}

function unref<T>(t: T): T {
  (t as { unref?: () => void }).unref?.();
  return t;
}

export let sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** For tests: replace the backoff sleep. */
export function setSleep(fn: (ms: number) => Promise<void>): void {
  sleep = fn;
}

export function backoff(attempt: number, retryAfter?: number): number {
  if (retryAfter !== undefined && retryAfter >= 0) return Math.min(retryAfter, 60) * 1000;
  const cap = Math.min(8, 0.5 * 2 ** (attempt - 1));
  return Math.random() * cap * 1000;
}

async function errorCode(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { code?: string } };
    return (body && typeof body.error === "object" && body.error.code) || "";
  } catch {
    return "";
  }
}

/** Milliseconds to wait before sending the request again, or undefined when it should not be sent again. */
async function retryDelay(res: Response, attempt: number): Promise<number | undefined> {
  if (res.status !== 409 && !RETRY_STATUSES.has(res.status)) return undefined;
  const code = await errorCode(res.clone());
  if (res.status === 409) return code === IN_PROGRESS_CODE ? Math.min(8, 2 ** attempt) * 1000 : undefined;
  return RETRY_CODES.has(code) ? backoff(attempt, parseRetryAfter(res.headers.get("Retry-After"))) : undefined;
}

function parseRetryAfter(v: string | null): number | undefined {
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, n) : undefined;
}

export async function raiseForError(res: Response): Promise<void> {
  if (res.ok) return;
  let code = "error";
  let message = res.statusText || "request failed";
  let requestId: string | undefined;
  const text = await res.text();
  try {
    const body = JSON.parse(text) as { error?: { code?: string; message?: string; request_id?: string } };
    if (body && typeof body.error === "object") {
      code = body.error.code || code;
      message = body.error.message || message;
      requestId = body.error.request_id;
    }
  } catch {
    if (text) message = text.trim().slice(0, 500);
  }
  requestId = requestId ?? res.headers.get("X-Request-Id") ?? undefined;
  throw errorForStatus(res.status, message, code, requestId, parseRetryAfter(res.headers.get("Retry-After")));
}

export class Http {
  constructor(readonly config: ResolvedConfig) {}

  url(path: string, params?: Record<string, string | undefined>): string {
    const u = new URL(this.config.apiUrl + path);
    for (const [k, v] of Object.entries(params ?? {})) {
      if (v !== undefined) u.searchParams.set(k, v);
    }
    return u.toString();
  }

  private async send(method: string, path: string, opts: RequestOptions): Promise<Response> {
    const headers: Record<string, string> = {
      "User-Agent": this.config.userAgent,
      "X-Deploy-Token": this.config.deployKey,
      Accept: "application/json",
      ...opts.headers,
    };
    let body: BodyInit | undefined;
    if (opts.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.json);
    } else if (opts.body !== undefined) {
      body = opts.body as BodyInit;
    }
    // timeout bounds the whole exchange (0: none); the response headers must arrive within the request timeout
    // even for streams, so a server that never answers cannot hang the caller.
    const timeout = opts.timeout ?? this.config.requestTimeout;
    const controller = new AbortController();
    const abort = () => controller.abort(new DOMException("timed out", "TimeoutError"));
    if (timeout > 0) unref(setTimeout(abort, timeout * 1000));
    const headerTimer = setTimeout(abort, this.config.requestTimeout * 1000);
    try {
      const res = await this.config.fetch(this.url(path, opts.params), {
        method,
        headers,
        body,
        signal: controller.signal,
        redirect: "manual",
      });
      clearTimeout(headerTimer);
      return res;
    } catch (err) {
      clearTimeout(headerTimer);
      if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
        throw new ConvoxTimeoutError(`${method} ${path} timed out`);
      }
      throw new ConvoxConnectionError(`could not reach ${this.config.apiUrl}: ${String(err)}`);
    }
  }

  /** Send a request and return the response, throwing a typed error for non-2xx statuses. */
  async request(method: string, path: string, opts: RequestOptions = {}): Promise<Response> {
    const attempts = (opts.retry ? this.config.maxRetries : 0) + 1;
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await this.send(method, path, opts);
      } catch (err) {
        if (attempt < attempts && (err instanceof ConvoxConnectionError || err instanceof ConvoxTimeoutError)) {
          await sleep(backoff(attempt));
          continue;
        }
        throw err;
      }
      const delay = attempt < attempts ? await retryDelay(res, attempt) : undefined;
      if (delay !== undefined) {
        await res.body?.cancel();
        await sleep(delay);
        continue;
      }
      await raiseForError(res);
      return res;
    }
  }

  async json<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const res = await this.request(method, path, opts);
    return (await res.json()) as T;
  }

  /** Send a request whose response is read as a stream. Never retried. */
  async stream(method: string, path: string, opts: RequestOptions = {}): Promise<Response> {
    const res = await this.send(method, path, { ...opts, timeout: opts.timeout ?? 0 });
    await raiseForError(res);
    if (!res.body) throw new ConvoxAPIError("the response had no body", res.status, "empty_response");
    return res;
  }
}

/** Yield the lines of a streamed body. */
export async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      yield buf.slice(0, nl);
      buf = buf.slice(nl + 1);
    }
  }
  buf += decoder.decode();
  if (buf) yield buf;
}
