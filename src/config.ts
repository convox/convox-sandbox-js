import { ConvoxAuthError } from "./errors.js";

export const DEFAULT_API_URL = "https://console.convox.com";
export const VERSION = "0.1.0";

export interface ConvoxConfig {
  /** A deploy key with the Sandbox role. Defaults to CONVOX_DEPLOY_KEY. */
  deployKey?: string;
  /** Defaults to CONVOX_API_URL, then https://console.convox.com. */
  apiUrl?: string;
  /** The cloud machine or rack new sandboxes run on. Defaults to CONVOX_TARGET. */
  target?: string;
  /** Seconds before one HTTP request gives up. */
  requestTimeout?: number;
  /** Retries for idempotent requests on 429, 502, 503, 504 and network errors. */
  maxRetries?: number;
  /** Added to the User-Agent, e.g. "my-agent/1.2". */
  source?: string;
  /** A fetch implementation; the global fetch by default. */
  fetch?: typeof fetch;
}

export interface ResolvedConfig {
  deployKey: string;
  apiUrl: string;
  target: string | undefined;
  requestTimeout: number;
  maxRetries: number;
  userAgent: string;
  fetch: typeof fetch;
}

function env(name: string): string | undefined {
  const v = typeof process !== "undefined" ? process.env[name] : undefined;
  return v === undefined || v === "" ? undefined : v;
}

export function resolveConfig(config: ConvoxConfig = {}): ResolvedConfig {
  const deployKey = config.deployKey ?? env("CONVOX_DEPLOY_KEY");
  if (!deployKey) {
    throw new ConvoxAuthError("no deploy key: pass deployKey or set CONVOX_DEPLOY_KEY", 401, "missing_deploy_key");
  }
  const apiUrl = (config.apiUrl ?? env("CONVOX_API_URL") ?? DEFAULT_API_URL).replace(/\/+$/, "");
  let userAgent = `convox-sandbox-js/${VERSION}`;
  if (config.source) userAgent += ` ${config.source}`;
  return {
    deployKey,
    apiUrl,
    target: config.target ?? env("CONVOX_TARGET"),
    requestTimeout: config.requestTimeout ?? 30,
    maxRetries: config.maxRetries ?? 2,
    userAgent,
    fetch: config.fetch ?? globalThis.fetch.bind(globalThis),
  };
}
