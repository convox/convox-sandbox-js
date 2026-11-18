import type { Http } from "./http.js";
import type { FileInfo } from "./types.js";

/** Files in one sandbox. Reach it as `sandbox.fs`. */
export class FileSystem {
  private readonly path: string;

  constructor(private readonly http: Http, sandboxId: string) {
    this.path = `/apis/v1/sandboxes/${encodeURIComponent(sandboxId)}/toolbox/files`;
  }

  /** Write a file, creating parent directories. Strings are written as UTF-8. */
  async uploadFile(content: Uint8Array | string, remotePath: string, opts: { mode?: string } = {}): Promise<void> {
    const body = typeof content === "string" ? new TextEncoder().encode(content) : content;
    await this.http.request("PUT", `${this.path}/upload`, {
      params: { path: remotePath, mode: opts.mode },
      body,
      headers: { "Content-Type": "application/octet-stream" },
      retry: true,
    });
  }

  /** Read a file's bytes. */
  async downloadFile(remotePath: string): Promise<Uint8Array> {
    const res = await this.http.stream("GET", `${this.path}/download`, { params: { path: remotePath } });
    return new Uint8Array(await res.arrayBuffer());
  }

  async listFiles(path: string): Promise<FileInfo[]> {
    return this.http.json("GET", this.path, { params: { path }, retry: true });
  }

  async getFileInfo(path: string): Promise<FileInfo> {
    return this.http.json("GET", `${this.path}/info`, { params: { path }, retry: true });
  }

  /** Create a directory and any missing parents. */
  async createFolder(path: string, mode?: string): Promise<void> {
    await this.http.request("POST", `${this.path}/folder`, { json: mode ? { path, mode } : { path }, retry: true });
  }

  /** Delete a file, or a directory; a non-empty directory needs `recursive`. */
  async deleteFile(path: string, recursive = false): Promise<void> {
    await this.http.request("DELETE", this.path, {
      params: { path, recursive: recursive ? "true" : undefined },
      retry: true,
    });
  }

  async moveFiles(source: string, destination: string): Promise<void> {
    await this.http.request("POST", `${this.path}/move`, { json: { source, destination } });
  }
}
