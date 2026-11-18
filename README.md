# @convox/sandbox

Isolated sandboxes for AI agents, on Convox Cloud machines and your own racks. This is the TypeScript SDK; the
Python SDK is `convox-sandbox`. Both use the same API (`console3/api/openapi/sandboxes.v1.yaml`, vendored in
`spec/`).

Node.js 18.17 or newer. No runtime dependencies.

```bash
npm install @convox/sandbox
export CONVOX_DEPLOY_KEY=...   # a deploy key with the Sandbox role
```

```ts
import { Convox } from "@convox/sandbox";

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

Configuration comes from `new Convox({...})`, then `CONVOX_DEPLOY_KEY`, `CONVOX_API_URL` and `CONVOX_TARGET`.
Idempotent requests and creates (which carry an `Idempotency-Key`) are retried on 429, 502, 503, 504 and network
errors. Errors are typed: `ConvoxAuthError`, `ConvoxNotFoundError`, `ConvoxConflictError`,
`ConvoxValidationError`, `ConvoxRateLimitError` (with `retryAfter`), `ConvoxServerError`,
`ConvoxConnectionError` and `ConvoxTimeoutError`.

Not yet in this SDK (use the Python SDK or the API): sessions, terminals, git, snapshots, warm pools, SSH access and
webhook management.

## Verifying webhooks

```ts
import { verifySignature } from "@convox/sandbox";

const event = verifySignature(rawBody, req.headers["x-convox-signature"], process.env.CONVOX_WEBHOOK_SECRET!);
```

Verify the raw body before parsing it. Deliveries older than five minutes are rejected (`tolerance`).

## Development

```bash
npm install
npm test                          # unit tests, mocked fetch
npm run check-spec                # spec/ matches console3
CONVOX_SANDBOX_DEVSERVER_BIN=/path/to/sandbox-devserver npm run test:integration
```

Build the devserver with `TEST=true go build -mod=vendor -o /path/to/sandbox-devserver ./cmd/sandbox-devserver` in
`console3`.
