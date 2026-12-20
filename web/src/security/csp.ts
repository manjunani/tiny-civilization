export const ANTHROPIC_API_ORIGIN = "https://api.anthropic.com";
export const OFFICIAL_SERVER_URL = "https://civ-server-production.up.railway.app";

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

export function headerContentSecurityPolicy(serverUrl: string | undefined | null): string {
  const configured = (serverUrl ?? "").trim();
  return `${contentSecurityPolicy(connectSources(configured.length > 0 ? configured : OFFICIAL_SERVER_URL))}; frame-ancestors 'none'`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function vercelHeaderPolicies(vercelConfig: unknown): string[] {
  if (!isRecord(vercelConfig) || !Array.isArray(vercelConfig.headers)) return [];
  const policies: string[] = [];
  for (const rule of vercelConfig.headers) {
    if (!isRecord(rule) || !Array.isArray(rule.headers)) continue;
    for (const header of rule.headers) {
      if (isRecord(header) && typeof header.key === "string" && header.key.toLowerCase() === "content-security-policy" && typeof header.value === "string") {
        policies.push(header.value);
      }
    }
  }
  return policies;
}

export function headerPolicyDrift(vercelConfig: unknown, serverUrl: string | undefined | null): string | null {
  const expected = headerContentSecurityPolicy(serverUrl);
  const found = vercelHeaderPolicies(vercelConfig);
  if (found.length === 0) return `web/vercel.json has no Content-Security-Policy header. Set it to:\n${expected}`;
  if (found.every((policy) => policy === expected)) return null;
  return `web/vercel.json's Content-Security-Policy does not match VITE_CIV_SERVER_URL. Vercel reads that file before the build, so update it to:\n${expected}`;
}
