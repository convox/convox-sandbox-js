import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sign, verifySignature, WebhookSignatureError } from "../src/index.js";

const BODY = '{"a":1}';
const HEADER = "t=1700000000,v1=38877139021993b830af32feea6e18a8da83eb2f6e49ee50bd9e4cf4ca4d3789";

describe("webhooks", () => {
  it("matches the console's signature", () => {
    assert.equal(sign(BODY, "whsec_test", 1700000000), HEADER);
    assert.deepEqual(verifySignature(BODY, HEADER, "whsec_test", { now: 1700000100 }), { a: 1 });
    assert.deepEqual(verifySignature(new TextEncoder().encode(BODY), HEADER, "whsec_test", { tolerance: 0 }), { a: 1 });
  });

  it("rejects bad deliveries", () => {
    const bad: [string | undefined, string, number, RegExp][] = [
      [undefined, "whsec_test", 1700000000, /malformed/],
      ["v1=abc", "whsec_test", 1700000000, /malformed/],
      ["t=1700000000,v1=00", "whsec_test", 1700000000, /no signature/],
      [HEADER, "whsec_other", 1700000000, /no signature/],
      [HEADER, "whsec_test", 1700001000, /tolerance/],
    ];
    for (const [header, secret, now, match] of bad) {
      assert.throws(() => verifySignature(BODY, header, secret, { now }), (e: unknown) => {
        assert.ok(e instanceof WebhookSignatureError);
        assert.match((e as Error).message, match);
        return true;
      });
    }
  });
});

describe("webhook edge cases", () => {
  it("refuses an empty secret and odd timestamps", () => {
    assert.throws(() => verifySignature(BODY, HEADER, ""), WebhookSignatureError);
    assert.throws(() => verifySignature(BODY, "t=99999999999999999999,v1=00", "s", { tolerance: 0 }), WebhookSignatureError);
  });
});
