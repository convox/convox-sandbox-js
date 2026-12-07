# @convox-dev/sandbox

Isolated sandboxes for AI agents on your Convox racks. This is the TypeScript SDK; the Python SDK is
[`convox-sandbox`](https://pypi.org/project/convox-sandbox/). Both use the same API, whose OpenAPI contract is in
`spec/`.

Node.js 18.17 or newer. No runtime dependencies.

```bash
npm install @convox-dev/sandbox
export CONVOX_DEPLOY_KEY=...   # a deploy key with the Sandbox role
```

```ts
import { Convox } from "@convox-dev/sandbox";

const cx = new Convox();
const sandbox = await cx.create({ language: "python", labels: { agent: "demo" } });
try {
  const res = await sandbox.process.executeCommand("python3 -c 'print(6*7)'");
  console.log(res.exitCode, res.result);

  await sandbox.fs.uploadFile("hello", "notes/a.txt");
  console.log(new TextDecoder().decode(await sandbox.fs.downloadFile("notes/a.txt")));
} finally {
  await sandbox.delete();
}
```

## What is here

| Area | Methods |
|---|---|
| Client | `create`, `get`, `list` (async iterator, label filter), `start`, `stop`, `delete`, `listTargets` |
| Sandbox | `refreshData`, `start`, `stop`, `delete`, `setLabels`, `getPreviewLink`, `getMetrics` |
| `sandbox.process` | `executeCommand`, `codeRun` (both stream output through `onOutput`) |
| `sandbox.fs` | `uploadFile`, `downloadFile`, `listFiles`, `getFileInfo`, `createFolder`, `deleteFile`, `moveFiles` |
| Webhooks | `verifySignature`, `sign` |

Create parameters are camelCase (`autoStopInterval`, `networkAllowList`, `secrets`, `domainAllowList`, ...); they are
sent as the API's snake_case fields.

Configuration comes from `new Convox({...})`, then `CONVOX_DEPLOY_KEY`, `CONVOX_API_URL` and `CONVOX_TARGET` (a
rack id).

Idempotent requests and creates (which carry an `Idempotency-Key`) are retried on network errors, on 429, and on
502, 503 and 504 when the answer comes from a proxy or carries the code `rate_limited`, `volume_busy` or
`agent_unavailable`. Any other error code is returned at once. A 409 `idempotency_in_progress` waits for the first
attempt and asks again with the same key. Errors are typed: `ConvoxAuthError`, `ConvoxNotFoundError`, `ConvoxConflictError`,
`ConvoxValidationError`, `ConvoxRateLimitError` (with `retryAfter`), `ConvoxServerError`,
`ConvoxConnectionError` and `ConvoxTimeoutError`.

`listTargets` reports each rack's `isolation`: `hardened`, `standard`, or `none` when the rack applies no network
policy to sandboxes (`network_policy_enable` is not on, or it is not an AWS rack), in which case a sandbox can reach
other pods and the rack API. `resources.gpu` is not available yet; a value above 0 is refused.

Stopping an ephemeral sandbox deletes it, and `stop()` then leaves it in state `destroyed`.

Not yet in this SDK (use the Python SDK or the API): sessions, terminals, git, snapshots, warm pools, SSH access and
webhook management.

## Verifying webhooks

```ts
import { verifySignature } from "@convox-dev/sandbox";

const event = verifySignature(rawBody, req.headers["x-convox-signature"], process.env.CONVOX_WEBHOOK_SECRET!);
```

Verify the raw body before parsing it. Deliveries older than five minutes are rejected (`tolerance`).

## Development

```bash
npm install
npm test          # unit tests, mocked fetch
```

### Releasing

Publishing a GitHub Release whose tag is `vX.Y.Z` runs the tests and publishes that version to npm. The tag must
match `version` in `package.json` (and `VERSION` in `src/config.ts`, which a test holds to it). A version that is
already on npm cannot be published again.
