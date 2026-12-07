import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { Convox, ConvoxConflictError, ConvoxNotFoundError, ConvoxServerError } from "../src/index.js";
import { poll } from "../src/client.js";
import { setSleep } from "../src/http.js";
import { json, mockFetch, SB, sandboxJson, SID } from "./mock.js";

const API = "https://api.test";
const err = (status: number, code: string, headers: Record<string, string> = {}) =>
  json(status, { error: { code, message: code, request_id: "r" } }, headers);

let slept: number[];

beforeEach(() => {
  slept = [];
  setSleep(async (ms) => {
    slept.push(ms);
  });
  poll.min = 0;
  poll.max = 0;
});

function client(routes: Parameters<typeof mockFetch>[0]) {
  const m = mockFetch(routes);
  return { m, cx: new Convox({ deployKey: "k", apiUrl: API, fetch: m.fetch }) };
}

describe("retries", () => {
  it("sends a request again only for codes that can pass on a second try", async () => {
    for (const code of ["rate_limited", "volume_busy", "agent_unavailable"]) {
      const { m, cx } = client({ [`GET ${SB}`]: [err(503, code), json(200, sandboxJson())] });
      await cx.get(SID);
      assert.equal(m.calls.length, 2, code);
    }
    for (const body of ["bad gateway", '["not","an","envelope"]', '{"error":"a string"}']) {
      const proxy = client({ [`GET ${SB}`]: [() => new Response(body, { status: 502 }), json(200, sandboxJson())] });
      await proxy.cx.get(SID);
      assert.equal(proxy.m.calls.length, 2, `no code in ${body}`);
    }
  });

  it("waits as long as the server asks", async () => {
    const { cx } = client({ [`GET ${SB}`]: [err(503, "volume_busy", { "Retry-After": "5" }), json(200, sandboxJson())] });
    await cx.get(SID);
    assert.deepEqual(slept, [5000]);
  });

  it("returns a failure that a second try cannot fix at once", async () => {
    for (const [status, code] of [
      [503, "target_unavailable"],
      [503, "network_limits_unavailable"],
      [502, "snapshot_failed"],
      [503, "internal_error"],
    ] as const) {
      const { m, cx } = client({ [`GET ${SB}`]: err(status, code) });
      await assert.rejects(cx.get(SID), (e: unknown) => e instanceof ConvoxServerError && e.code === code);
      assert.equal(m.calls.length, 1, code);
    }
  });

  it("waits for a first attempt that is still running, with the same key", async () => {
    const { m, cx } = client({
      "POST /apis/v1/sandboxes": [err(409, "idempotency_in_progress"), err(409, "idempotency_in_progress"), json(201, sandboxJson())],
    });
    await cx.create();
    assert.equal(m.calls.length, 3);
    assert.equal(new Set(m.calls.map((c) => c.headers.get("Idempotency-Key"))).size, 1);
    assert.deepEqual(slept.slice(0, 2), [2000, 4000]);
  });

  it("does not retry any other conflict", async () => {
    const { m, cx } = client({ "POST /apis/v1/sandboxes": err(409, "sandbox_name_taken") });
    await assert.rejects(cx.create({ name: "taken" }), ConvoxConflictError);
    assert.equal(m.calls.length, 1);
  });
});

describe("ephemeral sandboxes", () => {
  it("a stop that deletes the sandbox ends destroyed", async () => {
    const { cx } = client({
      [`GET ${SB}`]: [json(200, sandboxJson()), err(404, "sandbox_not_found")],
      [`POST ${SB}/stop`]: json(202, sandboxJson("stopping")),
    });
    const sandbox = await cx.get(SID);
    await sandbox.stop();
    assert.equal(sandbox.state, "destroyed");
  });

  it("a sandbox that disappears while starting is still an error", async () => {
    const { cx } = client({
      [`GET ${SB}`]: [json(200, sandboxJson("stopped")), err(404, "sandbox_not_found")],
      [`POST ${SB}/start`]: json(202, sandboxJson("creating")),
    });
    const sandbox = await cx.get(SID);
    await assert.rejects(sandbox.start(), ConvoxNotFoundError);
  });
});

describe("targets", () => {
  it("passes through a rack with no network isolation", async () => {
    const { cx } = client({
      "GET /apis/v1/targets": json(200, {
        items: [{ id: "r-1", kind: "rack", name: "prod", enabled: true, default: true, isolation: "none", max_concurrent: 5 }],
      }),
    });
    const [target] = await cx.listTargets();
    assert.equal(target!.isolation, "none");
    assert.equal(target!.kind, "rack");
  });
});
