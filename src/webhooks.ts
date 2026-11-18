import { createHmac, timingSafeEqual } from "node:crypto";

export const SIGNATURE_HEADER = "X-Convox-Signature";
export const DEFAULT_TOLERANCE = 300;

/** The delivery's signature is missing, malformed, wrong or too old. */
export class WebhookSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookSignatureError";
  }
}

export interface WebhookEvent {
  id: string;
  type: string;
  organization_id: string;
  created_at: string;
  data: Record<string, unknown>;
}

/** The signature header value for `payload` sent at `timestamp` (unix seconds). */
export function sign(payload: string | Uint8Array, secret: string, timestamp: number): string {
  const mac = createHmac("sha256", secret);
  mac.update(`${timestamp}.`);
  mac.update(payload);
  return `t=${timestamp},v1=${mac.digest("hex")}`;
}

/**
 * Check a delivery against the raw request body and return its event. Pass `tolerance: 0` to skip the age check.
 * @throws WebhookSignatureError
 */
export function verifySignature(
  payload: string | Uint8Array,
  header: string | null | undefined,
  secret: string,
  opts: { tolerance?: number; now?: number } = {},
): WebhookEvent {
  if (!secret) throw new WebhookSignatureError("an empty secret cannot verify a delivery");
  let timestamp: number | undefined;
  const candidates: string[] = [];
  for (const part of (header ?? "").split(",")) {
    const [key, value = ""] = part.trim().split("=", 2);
    if (key === "t" && /^[0-9]{1,12}$/.test(value)) timestamp = Number(value);
    else if (key === "v1" && value) candidates.push(value);
  }
  if (timestamp === undefined || candidates.length === 0) throw new WebhookSignatureError("malformed signature header");
  const tolerance = opts.tolerance ?? DEFAULT_TOLERANCE;
  const now = opts.now ?? Date.now() / 1000;
  if (tolerance > 0 && Math.abs(now - timestamp) > tolerance) {
    throw new WebhookSignatureError("the signature timestamp is outside the tolerance");
  }
  const expected = Buffer.from(sign(payload, secret, timestamp).split(",v1=")[1] ?? "");
  const ok = candidates.some((c) => {
    const got = Buffer.from(c);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!ok) throw new WebhookSignatureError("no signature matches");
  const text = typeof payload === "string" ? payload : new TextDecoder().decode(payload);
  return JSON.parse(text) as WebhookEvent;
}
