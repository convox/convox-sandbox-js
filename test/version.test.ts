import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

import { VERSION } from "../src/index.js";

it("the version in the User-Agent is the published version", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
  assert.equal(VERSION, pkg.version);
});
