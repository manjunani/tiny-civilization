export const ANTHROPIC_API_ORIGIN = "https://api.anthropic.com";

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

export interface ServerOrigins {
  http: string;
  ws: string;
}

export function serverOrigins(serverUrl: string | undefined | null): ServerOrigins | null {
  const trimmed = (serverUrl ?? "").trim();
  if (trimmed.length === 0) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`VITE_CIV_SERVER_URL is not a URL: ${trimmed}`);
  }
  if (url.protocol === "https:") return { http: url.origin, ws: `wss://${url.host}` };
  if (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)) return { http: url.origin, ws: `ws://${url.host}` };
  throw new Error(`VITE_CIV_SERVER_URL must be an https:// address (http:// is allowed only for localhost): ${trimmed}`);
}

export function connectSources(serverUrl: string | undefined | null): string[] {
  const origins = serverOrigins(serverUrl);
  return ["'self'", ANTHROPIC_API_ORIGIN, ...(origins ? [origins.http, origins.ws] : [])];
}

export function contentSecurityPolicy(connectSrc: readonly string[]): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connectSrc.join(" ")}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

export function metaContentSecurityPolicy(serverUrl: string | undefined | null): string {
  return contentSecurityPolicy(connectSources(serverUrl));
}
