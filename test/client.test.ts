import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  Convox,
  ConvoxAPIError,
  ConvoxAuthError,
  ConvoxNotFoundError,
  ConvoxRateLimitError,
  ConvoxServerError,
  ConvoxTimeoutError,
  ConvoxValidationError,
} from "../src/index.js";
import { poll } from "../src/client.js";
import { setSleep } from "../src/http.js";
import { json, mockFetch, ndjson, SB, sandboxJson, SID } from "./mock.js";

const API = "https://api.test";

beforeEach(() => {
  setSleep(async () => {});
  poll.min = 0;
  poll.max = 0;
  delete process.env.CONVOX_DEPLOY_KEY;
  delete process.env.CONVOX_TARGET;
});

describe("config", () => {
  it("needs a deploy key", () => {
    assert.throws(() => new Convox({ apiUrl: API }), ConvoxAuthError);
  });

  it("reads the environment", async () => {
    process.env.CONVOX_DEPLOY_KEY = "env-key";
    process.env.CONVOX_TARGET = "m-env";
    const m = mockFetch({ "POST /apis/v1/sandboxes": json(201, sandboxJson()) });
    await new Convox({ apiUrl: API, fetch: m.fetch }).create();
    const call = m.calls[0]!;
    assert.equal(call.headers.get("X-Deploy-Token"), "env-key");
    assert.match(call.headers.get("User-Agent") ?? "", /^convox-sandbox-js\//);
    assert.equal(JSON.parse(call.body).target, "m-env");
  });
});

describe("lifecycle", () => {
  it("creates with snake_case params and waits until started", async () => {
    const m = mockFetch({
      "POST /apis/v1/sandboxes": json(201, sandboxJson("creating")),
      [`GET ${SB}`]: [json(200, sandboxJson("creating")), json(200, sandboxJson("started"))],
    });
    const cx = new Convox({ deployKey: "k", apiUrl: API, target: "m-1", fetch: m.fetch });
    const sandbox = await cx.create({
      name: "agent",
      resources: { cpu: 2 },
      envVars: { A: "1" },
      autoStopInterval: 30,
      networkAllowList: "8.8.8.0/24",
      secrets: ["OPENAI_API_KEY"],
    });
    assert.equal(sandbox.state, "started");
    const body = JSON.parse(m.calls[0]!.body);
    assert.deepEqual(body, {
      name: "agent",
      target: "m-1",
      resources: { cpu: 2 },
      env_vars: { A: "1" },
      auto_stop_interval: 30,
      network_allow_list: "8.8.8.0/24",
      secrets: ["OPENAI_API_KEY"],
    });
    assert.ok(m.calls[0]!.headers.get("Idempotency-Key"));
  });

  it("retries a create with the same idempotency key", async () => {
    const m = mockFetch({
      "POST /apis/v1/sandboxes": [
        json(429, { error: { code: "rate_limited", message: "slow down", request_id: "r" } }),
        json(201, sandboxJson()),
      ],
    });
    await new Convox({ deployKey: "k", apiUrl: API, fetch: m.fetch }).create();
    assert.equal(m.calls.length, 2);
    assert.equal(m.calls[0]!.headers.get("Idempotency-Key"), m.calls[1]!.headers.get("Idempotency-Key"));
  });

  it("reports a failed sandbox", async () => {
    const m = mockFetch({ "POST /apis/v1/sandboxes": json(201, sandboxJson("error", { error_reason: "no capacity" })) });
    await assert.rejects(new Convox({ deployKey: "k", apiUrl: API, fetch: m.fetch }).create(), /no capacity/);
  });

  it("times out waiting", async () => {
    const m = mockFetch({
      "POST /apis/v1/sandboxes": json(201, sandboxJson("creating")),
      [`GET ${SB}`]: json(200, sandboxJson("creating")),
    });
    poll.min = 5;
    poll.max = 5;
    setSleep((ms) => new Promise((r) => setTimeout(r, ms)));
    await assert.rejects(
      new Convox({ deployKey: "k", apiUrl: API, fetch: m.fetch }).create({}, { timeout: 0.02 }),
      ConvoxTimeoutError,
    );
  });

  it("gets, lists pages, stops, starts and deletes", async () => {
    const m = mockFetch({
      [`GET ${SB}`]: json(200, sandboxJson()),
      "GET /apis/v1/sandboxes": [
        json(200, { items: [sandboxJson()], next_cursor: "2" }),
        json(200, { items: [sandboxJson("stopped")], next_cursor: "" }),
      ],
      [`POST ${SB}/stop`]: json(202, sandboxJson("stopped")),
      [`POST ${SB}/start`]: json(202, sandboxJson("started")),
      [`DELETE ${SB}`]: json(200, sandboxJson("destroyed")),
      "GET /apis/v1/targets": json(200, { items: [{ id: "r-1", kind: "rack", name: "prod", enabled: true, default: true, isolation: "hardened", max_concurrent: 5 }] }),
    });
    const cx = new Convox({ deployKey: "k", apiUrl: API, fetch: m.fetch });
    const sandbox = await cx.get(SID);
    const listed = [];
    for await (const s of cx.list({ team: "ml" })) listed.push(s.state);
    assert.deepEqual(listed, ["started", "stopped"]);
    const listCall = m.calls.find((c) => c.url.pathname === "/apis/v1/sandboxes")!;
    assert.equal(listCall.url.searchParams.get("labels"), '{"team":"ml"}');
    await sandbox.stop();
    assert.equal(sandbox.state, "stopped");
    await sandbox.start();
    assert.equal(sandbox.state, "started");
    await sandbox.delete();
    assert.equal(sandbox.state, "destroyed");
    assert.equal((await cx.listTargets())[0]!.isolation, "hardened");
  });

  it("maps errors to classes", async () => {
    const err = (status: number, code: string, headers: Record<string, string> = {}) =>
      json(status, { error: { code, message: code, request_id: "req-9" } }, headers);
    const cases: [number, string, new (...a: any[]) => Error][] = [
      [401, "unauthorized", ConvoxAuthError],
      [404, "sandbox_not_found", ConvoxNotFoundError],
      [400, "invalid_request", ConvoxValidationError],
      [500, "internal_error", ConvoxServerError],
    ];
    for (const [status, code, cls] of cases) {
      const m = mockFetch({ [`GET ${SB}`]: err(status, code) });
      await assert.rejects(new Convox({ deployKey: "k", apiUrl: API, fetch: m.fetch, maxRetries: 0 }).get(SID), (e: any): boolean => {
        assert.ok(e instanceof cls, `${status} -> ${e.name}`);
        const ae = e as ConvoxAPIError;
        assert.equal(ae.code, code);
        assert.equal(ae.requestId, "req-9");
        return true;
      });
    }
    const m = mockFetch({ [`GET ${SB}`]: err(429, "rate_limited", { "Retry-After": "3" }) });
    await assert.rejects(new Convox({ deployKey: "k", apiUrl: API, fetch: m.fetch, maxRetries: 0 }).get(SID), (e: any) => {
      assert.ok(e instanceof ConvoxRateLimitError);
      assert.equal(e.retryAfter, 3);
      return true;
    });
  });
});

describe("toolbox", () => {
  async function sandbox(routes: Parameters<typeof mockFetch>[0], language?: "javascript") {
    const m = mockFetch({ "POST /apis/v1/sandboxes": json(201, sandboxJson()), ...routes });
    const s = await new Convox({ deployKey: "k", apiUrl: API, fetch: m.fetch }).create(language ? { language } : {});
    return { s, m };
  }

  it("streams command output", async () => {
    const { s, m } = await sandbox({
      [`POST ${SB}/toolbox/process/execute`]: ndjson(
        { type: "output", data: "hel" },
        { type: "heartbeat" },
        { type: "output", data: "lo\n" },
        { type: "exit", exit_code: 3 },
      ),
    });
    const chunks: string[] = [];
    const res = await s.process.executeCommand("echo hello", { cwd: "/tmp", timeout: 0, onOutput: (c) => chunks.push(c) });
    assert.deepEqual(res, { exitCode: 3, result: "hello\n", truncated: false, timedOut: false });
    assert.deepEqual(chunks, ["hel", "lo\n"]);
    const call = m.calls.at(-1)!;
    assert.equal(call.headers.get("Accept"), "application/x-ndjson");
    assert.deepEqual(JSON.parse(call.body), { command: "echo hello", timeout: 0, cwd: "/tmp" });
  });

  it("runs code in the sandbox's language", async () => {
    const { s, m } = await sandbox(
      { [`POST ${SB}/toolbox/process/code-run`]: ndjson({ type: "output", data: "2\n" }, { type: "exit", exit_code: 0 }) },
      "javascript",
    );
    assert.equal((await s.process.codeRun("console.log(1+1)", { argv: ["x"] })).result, "2\n");
    const body = JSON.parse(m.calls.at(-1)!.body);
    assert.equal(body.language, "javascript");
    assert.deepEqual(body.argv, ["x"]);
  });

  it("surfaces stream errors and early ends", async () => {
    const { s } = await sandbox({
      [`POST ${SB}/toolbox/process/execute`]: [
        ndjson({ type: "error", error: { code: "exec_failed", message: "boom" } }),
        ndjson({ type: "output", data: "x" }),
      ],
    });
    await assert.rejects(s.process.executeCommand("x"), /boom/);
    await assert.rejects(s.process.executeCommand("x"), /ended before/);
  });

  it("moves files", async () => {
    const info = { name: "a.txt", path: "/tmp/a.txt", is_dir: false, size: 5, mod_time: "2026-11-06T10:00:00Z", permissions: "0644", owner: "convox", group: "convox" };
    const { s, m } = await sandbox({
      [`PUT ${SB}/toolbox/files/upload`]: json(200, {}),
      [`GET ${SB}/toolbox/files/download`]: () => new Response("hello"),
      [`GET ${SB}/toolbox/files`]: json(200, [info]),
      [`GET ${SB}/toolbox/files/info`]: json(200, info),
      [`POST ${SB}/toolbox/files/folder`]: json(200, {}),
      [`DELETE ${SB}/toolbox/files`]: json(200, {}),
      [`POST ${SB}/toolbox/files/move`]: json(200, {}),
    });
    await s.fs.uploadFile("hello", "/tmp/a.txt", { mode: "0600" });
    const up = m.calls.at(-1)!;
    assert.equal(up.url.searchParams.get("path"), "/tmp/a.txt");
    assert.equal(up.url.searchParams.get("mode"), "0600");
    assert.equal(up.body, "hello");
    assert.equal(new TextDecoder().decode(await s.fs.downloadFile("/tmp/a.txt")), "hello");
    assert.equal((await s.fs.listFiles("/tmp"))[0]!.name, "a.txt");
    assert.equal((await s.fs.getFileInfo("/tmp/a.txt")).size, 5);
    await s.fs.createFolder("/tmp/d", "0755");
    assert.deepEqual(JSON.parse(m.calls.at(-1)!.body), { path: "/tmp/d", mode: "0755" });
    await s.fs.deleteFile("/tmp/d", true);
    assert.equal(m.calls.at(-1)!.url.searchParams.get("recursive"), "true");
    await s.fs.moveFiles("/tmp/a.txt", "/tmp/b.txt");
  });

  it("previews, metrics and labels", async () => {
    const { s } = await sandbox({
      [`GET ${SB}/ports/3000/preview-url`]: json(200, { port: 3000, url: "https://3000-x.preview.test", token: "t" }),
      [`GET ${SB}/toolbox/metrics`]: json(200, { timestamp: "2026-11-17T00:00:00Z", cpu_utilization: 5, cpu_limit: 1, memory_usage: 1, memory_limit: 2, memory_utilization: 50, disk_usage: 1, disk_limit: 2, disk_utilization: 50 }),
      [`PUT ${SB}/labels`]: json(200, sandboxJson("started", { labels: { a: "b" } })),
    });
    assert.equal((await s.getPreviewLink(3000)).token, "t");
    assert.equal((await s.getMetrics()).memory_utilization, 50);
    assert.deepEqual(await s.setLabels({ a: "b" }), { a: "b" });
  });
});

describe("timeouts", () => {
  it("a stream whose headers never arrive times out", async () => {
    const hang: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject((init.signal as AbortSignal).reason));
      });
    const m = mockFetch({ "POST /apis/v1/sandboxes": json(201, sandboxJson()) });
    const cx = new Convox({ deployKey: "k", apiUrl: API, fetch: m.fetch });
    const s = await cx.create();
    const slow = new Convox({ deployKey: "k", apiUrl: API, fetch: hang, requestTimeout: 0.05 });
    const stalled = new (s.constructor as any)(slow, s.info);
    await assert.rejects(stalled.process.executeCommand("x"), ConvoxTimeoutError);
  });
});
