import { randomUUID } from "node:crypto";

import { resolveConfig, type ConvoxConfig } from "./config.js";
import { ConvoxAPIError, ConvoxNotFoundError, ConvoxTimeoutError } from "./errors.js";
import { Http, sleep } from "./http.js";
import { Sandbox } from "./sandbox.js";
import type { CreateSandboxParams, SandboxInfo, SandboxState, Target } from "./types.js";

const POLL_MIN_MS = 250;
const POLL_MAX_MS = 2000;

/** For tests: how long waits pause between polls. */
export const poll = { min: POLL_MIN_MS, max: POLL_MAX_MS };

function createBody(params: CreateSandboxParams, target: string | undefined): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: params.name,
    target: params.target ?? target,
    image: params.image,
    snapshot: params.snapshot,
    language: params.language,
    resources: params.resources,
    env_vars: params.envVars,
    labels: params.labels,
    public: params.public,
    auto_stop_interval: params.autoStopInterval,
    auto_archive_interval: params.autoArchiveInterval,
    auto_delete_interval: params.autoDeleteInterval,
    ephemeral: params.ephemeral,
    ttl_minutes: params.ttlMinutes,
    network_block_all: params.networkBlockAll,
    network_allow_list: params.networkAllowList,
    otel_endpoint_override: params.otelEndpointOverride,
    secrets: params.secrets,
    domain_allow_list: params.domainAllowList,
  };
  for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
  return body;
}

/**
 * Creates and manages sandboxes. No request is made until the first method call.
 *
 * @example
 * const cx = new Convox();
 * const sandbox = await cx.create();
 * console.log((await sandbox.process.executeCommand("echo hi")).result);
 * await sandbox.delete();
 */
export class Convox {
  /** @internal */
  readonly http: Http;

  constructor(config: ConvoxConfig = {}) {
    this.http = new Http(resolveConfig(config));
  }

  /** Create a sandbox and wait until it is started. A retried request never creates a second sandbox. */
  async create(params: CreateSandboxParams = {}, opts: { timeout?: number } = {}): Promise<Sandbox> {
    const info = await this.http.json<SandboxInfo>("POST", "/apis/v1/sandboxes", {
      json: createBody(params, this.http.config.target),
      headers: { "Idempotency-Key": randomUUID() },
      retry: true,
    });
    const sandbox = new Sandbox(this, info, params.language);
    await this.wait(sandbox, ["started"], opts.timeout ?? 60);
    return sandbox;
  }

  /** Fetch a sandbox by id or name. */
  async get(idOrName: string): Promise<Sandbox> {
    const info = await this.http.json<SandboxInfo>("GET", `/apis/v1/sandboxes/${encodeURIComponent(idOrName)}`, {
      retry: true,
    });
    return new Sandbox(this, info);
  }

  /** List sandboxes, optionally only those carrying every one of `labels`. */
  async *list(labels?: Record<string, string>): AsyncGenerator<Sandbox> {
    let cursor = "";
    for (;;) {
      const page = await this.http.json<{ items: SandboxInfo[]; next_cursor: string }>("GET", "/apis/v1/sandboxes", {
        params: { labels: labels ? JSON.stringify(labels) : undefined, cursor: cursor || undefined },
        retry: true,
      });
      for (const info of page.items) yield new Sandbox(this, info);
      if (!page.next_cursor) return;
      cursor = page.next_cursor;
    }
  }

  async start(sandbox: Sandbox, timeout = 60): Promise<void> {
    await this.lifecycle(sandbox, "start");
    await this.wait(sandbox, ["started"], timeout);
  }

  async stop(sandbox: Sandbox, timeout = 60): Promise<void> {
    await this.lifecycle(sandbox, "stop");
    await this.wait(sandbox, ["stopped", "archived", "destroyed"], timeout);
  }

  async delete(sandbox: Sandbox): Promise<void> {
    sandbox.update(
      await this.http.json("DELETE", `/apis/v1/sandboxes/${encodeURIComponent(sandbox.id)}`, {
        headers: { "Idempotency-Key": randomUUID() },
        retry: true,
      }),
    );
  }

  /** The racks sandboxes can run on. */
  async listTargets(): Promise<Target[]> {
    return (await this.http.json<{ items: Target[] }>("GET", "/apis/v1/targets", { retry: true })).items;
  }

  private async lifecycle(sandbox: Sandbox, action: "start" | "stop"): Promise<void> {
    sandbox.update(
      await this.http.json("POST", `/apis/v1/sandboxes/${encodeURIComponent(sandbox.id)}/${action}`, {
        headers: { "Idempotency-Key": randomUUID() },
        retry: true,
      }),
    );
  }

  /** @internal */
  async wait(sandbox: Sandbox, states: SandboxState[], timeout: number): Promise<void> {
    const deadline = timeout === 0 ? Infinity : Date.now() + timeout * 1000;
    let delay = poll.min;
    while (!states.includes(sandbox.state)) {
      if (sandbox.state === "error") {
        throw new ConvoxAPIError(
          `sandbox ${sandbox.id} failed: ${sandbox.info.error_reason || "unknown error"}`,
          500,
          "sandbox_error",
        );
      }
      if (Date.now() >= deadline) {
        throw new ConvoxTimeoutError(`sandbox ${sandbox.id} is ${sandbox.state} after ${timeout}s`);
      }
      await sleep(delay);
      delay = Math.min(delay * 2, poll.max);
      try {
        await sandbox.refreshData();
      } catch (err) {
        // The API reads a deleted sandbox as not found; an ephemeral one is deleted when it stops.
        if (!(err instanceof ConvoxNotFoundError) || !states.includes("destroyed")) throw err;
        sandbox.update({ ...sandbox.info, state: "destroyed" });
      }
    }
  }
}
