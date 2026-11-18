import type { Convox } from "./client.js";
import { FileSystem } from "./fs.js";
import { Process } from "./process.js";
import type { PortPreviewUrl, SandboxInfo, SandboxMetrics, SandboxState } from "./types.js";

/** A handle to one sandbox. Create one with `Convox.create` or fetch one with `Convox.get`. */
export class Sandbox {
  readonly process: Process;
  readonly fs: FileSystem;
  info: SandboxInfo;
  private language: string | undefined;

  constructor(private readonly client: Convox, info: SandboxInfo, language?: string) {
    this.info = info;
    this.language = language;
    this.process = new Process(client.http, info.id, () => this.language);
    this.fs = new FileSystem(client.http, info.id);
  }

  get id(): string {
    return this.info.id;
  }

  get name(): string {
    return this.info.name;
  }

  get state(): SandboxState {
    return this.info.state;
  }

  get labels(): Record<string, string> {
    return this.info.labels;
  }

  /** @internal */
  update(info: SandboxInfo): void {
    this.info = info;
  }

  private get url(): string {
    return `/apis/v1/sandboxes/${encodeURIComponent(this.id)}`;
  }

  /** Reload the sandbox's state. */
  async refreshData(): Promise<void> {
    this.info = await this.client.http.json("GET", this.url, { retry: true });
  }

  async start(timeout = 60): Promise<void> {
    await this.client.start(this, timeout);
  }

  async stop(timeout = 60): Promise<void> {
    await this.client.stop(this, timeout);
  }

  async delete(): Promise<void> {
    await this.client.delete(this);
  }

  async setLabels(labels: Record<string, string>): Promise<Record<string, string>> {
    this.info = await this.client.http.json("PUT", `${this.url}/labels`, { json: { labels }, retry: true });
    return this.info.labels;
  }

  /** The URL that reaches `port` in the sandbox, and the token to send as `X-Convox-Preview-Token`. */
  async getPreviewLink(port: number): Promise<PortPreviewUrl> {
    return this.client.http.json("GET", `${this.url}/ports/${Math.trunc(port)}/preview-url`, { retry: true });
  }

  /** CPU, memory and disk use. Needs the sandbox agent (Convox built-in images). */
  async getMetrics(): Promise<SandboxMetrics> {
    return this.client.http.json("GET", `${this.url}/toolbox/metrics`, { retry: true });
  }
}
