import { test } from "node:test";
import assert from "node:assert/strict";
import { network } from "../src/index.js";

test("presets merge in order without duplicates", () => {
  assert.deepEqual(network.combine(network.PYPI, ["PyPI.org ", "api.openai.com"]), ["pypi.org", "files.pythonhosted.org", "api.openai.com"]);
});

test("every preset fits in one allow list", () => {
  const all = Object.entries(network)
    .filter(([k, v]) => k === k.toUpperCase() && Array.isArray(v))
    .map(([, v]) => v as readonly string[]);
  assert.ok(all.length >= 15);
  assert.ok(network.combine(...all).length <= network.MAX_DOMAINS);
});

test("too many hosts are refused", () => {
  assert.throws(() => network.combine(Array.from({ length: 51 }, (_, i) => `h${i}.example.com`)), /at most 50/);
});
