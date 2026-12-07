export type SandboxState =
  | "creating"
  | "started"
  | "stopping"
  | "stopped"
  | "archiving"
  | "archived"
  | "error"
  | "destroyed"
  | (string & {});

export interface SandboxInfo {
  id: string;
  name: string;
  state: SandboxState;
  desired_state: string;
  target: string;
  target_kind: string;
  image: string;
  snapshot?: string | null;
  runtime_class?: string | null;
  cpu: number;
  memory: number;
  disk: number;
  gpu: number;
  labels: Record<string, string>;
  public: boolean;
  auto_stop_interval: number;
  auto_archive_interval: number;
  auto_delete_interval: number;
  ttl_minutes: number;
  error_reason?: string | null;
  recoverable: boolean;
  volume?: boolean;
  network_block_all?: boolean;
  network_allow_list?: string | null;
  otel_endpoint_override?: string | null;
  secrets?: string[];
  domain_allow_list?: string[];
  created_at: string;
  last_activity_at: string;
}

export interface Resources {
  cpu?: number;
  memory?: number;
  disk?: number;
  /** Not available yet: a value above 0 is refused with invalid_resources. */
  gpu?: number;
}

/** Create parameters. Pass image or snapshot, or neither for the default image. */
export interface CreateSandboxParams {
  name?: string;
  /** Rack id. */
  target?: string;
  image?: string;
  snapshot?: string;
  language?: "python" | "javascript" | "typescript";
  resources?: Resources;
  envVars?: Record<string, string>;
  labels?: Record<string, string>;
  public?: boolean;
  autoStopInterval?: number;
  autoArchiveInterval?: number;
  autoDeleteInterval?: number;
  ephemeral?: boolean;
  ttlMinutes?: number;
  networkBlockAll?: boolean;
  networkAllowList?: string;
  otelEndpointOverride?: string;
  /** Secret names; the sandbox sees placeholders the console's egress proxy swaps for values in HTTPS headers. */
  secrets?: string[];
  /** The only domains the sandbox can reach. */
  domainAllowList?: string[];
}

export interface ExecuteResponse {
  exitCode: number;
  result: string;
  truncated: boolean;
  timedOut: boolean;
}

export interface ExecuteOptions {
  cwd?: string;
  env?: Record<string, string>;
  /** Seconds before the command is killed (exit code 124). Defaults to 10; 0 means no limit. */
  timeout?: number;
  onOutput?: (chunk: string) => void;
}

export interface CodeRunOptions {
  argv?: string[];
  env?: Record<string, string>;
  timeout?: number;
  onOutput?: (chunk: string) => void;
}

export interface FileInfo {
  name: string;
  path: string;
  is_dir: boolean;
  is_symlink?: boolean;
  size: number;
  mod_time: string;
  permissions: string;
  owner: string;
  group: string;
}

export interface Target {
  id: string;
  kind: string;
  name: string;
  enabled: boolean;
  default: boolean;
  /** "none" means the rack applies no network policy to sandboxes: they can reach other pods and the rack API. */
  isolation: "none" | "standard" | "hardened" | (string & {});
  runtime_class?: string;
  max_concurrent: number;
  /** The largest sandbox this target accepts; missing from older consoles. */
  max_resources?: TargetResources;
}

export interface TargetResources {
  cpu: number;
  memory: number;
  disk: number;
}

export interface PortPreviewUrl {
  sandbox_id?: string;
  port: number;
  url: string;
  token: string;
}

export interface SandboxMetrics {
  timestamp: string;
  cpu_utilization: number;
  cpu_limit: number;
  memory_usage: number;
  memory_limit: number;
  memory_utilization: number;
  disk_usage: number;
  disk_limit: number;
  disk_utilization: number;
  disk_approximate?: boolean;
}
