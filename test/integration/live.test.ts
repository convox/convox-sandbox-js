import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { after, before, describe, it } from "node:test";

import { Convox } from "../../src/index.js";

const bin = process.env.CONVOX_SANDBOX_DEVSERVER_BIN;

describe("devserver", { skip: bin ? false : "set CONVOX_SANDBOX_DEVSERVER_BIN to a built cmd/sandbox-devserver" }, () => {
  let proc: ChildProcess;
  let cx: Convox;

  before(async () => {
    proc = spawn(bin!, [], { env: { ...process.env, TEST: "true", SESSION_KEY: "dev" }, stdio: ["ignore", "pipe", "inherit"] });
    const first = await new Promise<string>((resolve) => {
      const rl = createInterface({ input: proc.stdout! });
      rl.on("line", (line) => {
        if (line.startsWith("{")) {
          rl.close();
          resolve(line);
        }
      });
    });
    const info = JSON.parse(first) as { url: string; deploy_key: string; target: string };
    cx = new Convox({ deployKey: info.deploy_key, apiUrl: info.url, target: info.target });
  });

  after(() => {
    proc?.kill("SIGTERM");
  });

  it("creates, runs, moves files and deletes", async () => {
    const sandbox = await cx.create({ name: "ts-live", labels: { sdk: "ts" } });
    try {
      assert.equal(sandbox.state, "started");
      const out: string[] = [];
      const res = await sandbox.process.executeCommand("echo hi; exit 4", { onOutput: (c) => out.push(c) });
      assert.equal(res.exitCode, 4);
      assert.equal(res.result, "hi\n");
      assert.equal(out.join(""), "hi\n");

      const code = await sandbox.process.codeRun("print(6*7)");
      assert.equal(code.result.trim(), "42");

      await sandbox.fs.uploadFile("payload", "notes/a.txt");
      assert.equal(new TextDecoder().decode(await sandbox.fs.downloadFile("notes/a.txt")), "payload");
      const files = await sandbox.fs.listFiles("notes");
      assert.deepEqual(files.map((f) => f.name), ["a.txt"]);

      const listed = [];
      for await (const s of cx.list({ sdk: "ts" })) listed.push(s.id);
      assert.deepEqual(listed, [sandbox.id]);

      await sandbox.stop();
      assert.equal(sandbox.state, "stopped");
      await sandbox.start();
      assert.equal(sandbox.state, "started");
    } finally {
      await sandbox.delete();
    }
    assert.equal(sandbox.state, "destroyed");
  });
});
