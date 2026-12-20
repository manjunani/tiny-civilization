import { normalizeBaseUrl } from "./liveUrl";

export const DEV_LIVE_URL = "http://localhost:8787";

export interface LiveServerPolicy {
  locked: boolean;
  available: boolean;
  official: string | null;
  defaultUrl: string;
}

export interface LiveServerEnv {
  production: boolean;
  serverUrl: string | undefined;
}

function officialBase(serverUrl: string | undefined): string | null {
  const trimmed = (serverUrl ?? "").trim();
  if (trimmed.length === 0) return null;
  try {
    return normalizeBaseUrl(trimmed);
  } catch {
    return null;
  }
}

export function liveServerPolicy(env: LiveServerEnv): LiveServerPolicy {
  const official = officialBase(env.serverUrl);
  if (env.production) return { locked: true, available: official !== null, official, defaultUrl: official ?? "" };
  return { locked: false, available: true, official, defaultUrl: official ?? DEV_LIVE_URL };
}

export function liveUrlRefusal(policy: LiveServerPolicy, baseUrl: string): string | null {
  if (!policy.locked) return null;
  if (policy.official === null) return "This build has no live server configured.";
  return baseUrl === policy.official ? null : `This site connects only to its official server, ${policy.official}.`;
}

export const LIVE_SERVER: LiveServerPolicy = liveServerPolicy({
  production: import.meta.env.PROD,
  serverUrl: import.meta.env.VITE_CIV_SERVER_URL,
});
