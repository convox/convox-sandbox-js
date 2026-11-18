import { ConvoxConnectionError, ConvoxServerError } from "./errors.js";
import { lines, type Http } from "./http.js";
import type { CodeRunOptions, ExecuteOptions, ExecuteResponse } from "./types.js";

export const DEFAULT_EXEC_TIMEOUT = 10;

interface ExecEvent {
  type?: string;
  data?: string;
  exit_code?: number;
  truncated?: boolean;
  timed_out?: boolean;
  error?: { code?: string; message?: string; request_id?: string };
}

/** Commands and code in one sandbox. Reach it as `sandbox.process`. */
export class Process {
  private readonly path: string;

  constructor(
    private readonly http: Http,
    sandboxId: string,
    private readonly language: () => string | undefined,
  ) {
    this.path = `/apis/v1/sandboxes/${encodeURIComponent(sandboxId)}/toolbox/process`;
  }

  /** Run a shell command (`/bin/sh -c`) and wait for it. A non-zero exit code is data, not an error. */
  async executeCommand(command: string, opts: ExecuteOptions = {}): Promise<ExecuteResponse> {
    const body: Record<string, unknown> = { command, timeout: opts.timeout ?? DEFAULT_EXEC_TIMEOUT };
    if (opts.cwd !== undefined) body.cwd = opts.cwd;
    if (opts.env && Object.keys(opts.env).length) body.env = opts.env;
    return this.run(`${this.path}/execute`, body, opts.onOutput);
  }

  /** Run a snippet with the sandbox's interpreter: python3, or node for JavaScript and TypeScript sandboxes. */
  async codeRun(code: string, opts: CodeRunOptions = {}): Promise<ExecuteResponse> {
    const lang = this.language();
    const body: Record<string, unknown> = {
      code,
      language: lang === "javascript" || lang === "typescript" ? "javascript" : "python",
      timeout: opts.timeout ?? DEFAULT_EXEC_TIMEOUT,
    };
    if (opts.argv?.length) body.argv = opts.argv;
    if (opts.env && Object.keys(opts.env).length) body.env = opts.env;
    return this.run(`${this.path}/code-run`, body, opts.onOutput);
  }

  private async run(path: string, json: unknown, onOutput?: (chunk: string) => void): Promise<ExecuteResponse> {
    const res = await this.http.stream("POST", path, { json, headers: { Accept: "application/x-ndjson" } });
    const chunks: string[] = [];
    for await (const line of lines(res.body as ReadableStream<Uint8Array>)) {
      if (!line.trim()) continue;
      const ev = JSON.parse(line) as ExecEvent;
      if (ev.type === "output") {
        const data = String(ev.data ?? "");
        chunks.push(data);
        onOutput?.(data);
      } else if (ev.type === "exit") {
        return {
          exitCode: Number(ev.exit_code ?? 0),
          result: chunks.join(""),
          truncated: Boolean(ev.truncated),
          timedOut: Boolean(ev.timed_out),
        };
      } else if (ev.type === "error") {
        throw new ConvoxServerError(
          ev.error?.message ?? "command failed",
          res.status,
          ev.error?.code ?? "exec_failed",
          ev.error?.request_id,
        );
      }
    }
    throw new ConvoxConnectionError("the command's output stream ended before it reported an exit code");
  }
}
