import { describe, expect, it } from "vitest";
import { liveServerPolicy, liveUrlRefusal } from "../sim/liveServer";
import vercelText from "../../vercel.json?raw";
import {
  ANTHROPIC_API_ORIGIN,
  connectSources,
  headerContentSecurityPolicy,
  headerPolicyDrift,
  metaContentSecurityPolicy,
  OFFICIAL_SERVER_URL,
  serverOrigins,
  vercelHeaderPolicies,
} from "./csp";

describe("content security policy", () => {
  it("allows only self and the Anthropic API when no server is configured", () => {
    expect(connectSources(undefined)).toEqual(["'self'", ANTHROPIC_API_ORIGIN]);
    expect(connectSources("  ")).toEqual(["'self'", ANTHROPIC_API_ORIGIN]);
    expect(metaContentSecurityPolicy(undefined)).toContain(`connect-src 'self' ${ANTHROPIC_API_ORIGIN};`);
    expect(metaContentSecurityPolicy(undefined)).not.toMatch(/wss:|undefined/);
  });

  it("adds the official server's https and wss origins", () => {
    expect(serverOrigins("https://civ.example.org/world/")).toEqual({ http: "https://civ.example.org", ws: "wss://civ.example.org" });
    const policy = metaContentSecurityPolicy("https://civ.example.org:8443");
    expect(policy).toContain(`connect-src 'self' ${ANTHROPIC_API_ORIGIN} https://civ.example.org:8443 wss://civ.example.org:8443;`);
    expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval';");
    expect(policy).not.toContain("'unsafe-eval'");
  });

  it("refuses a plain http server unless it is on this machine", () => {
    expect(serverOrigins("http://localhost:8787")).toEqual({ http: "http://localhost:8787", ws: "ws://localhost:8787" });
    expect(() => serverOrigins("http://civ.example.org")).toThrow(/https/);
    expect(() => serverOrigins("not a url")).toThrow(/not a URL/);
  });
});

describe("live server policy", () => {
  it("keeps free entry in development", () => {
    const dev = liveServerPolicy({ production: false, serverUrl: undefined });
    expect(dev).toEqual({ locked: false, available: true, official: null, defaultUrl: "http://localhost:8787" });
    expect(liveUrlRefusal(dev, "http://anywhere.example:9000")).toBeNull();
  });

  it("limits a production build to the official server", () => {
    const prod = liveServerPolicy({ production: true, serverUrl: "https://civ.example.org/" });
    expect(prod).toEqual({ locked: true, available: true, official: "https://civ.example.org", defaultUrl: "https://civ.example.org" });
    expect(liveUrlRefusal(prod, "https://civ.example.org")).toBeNull();
    expect(liveUrlRefusal(prod, "https://evil.example")).toMatch(/only to its official server/);
  });

  it("turns live mode off in a production build without a server", () => {
    const prod = liveServerPolicy({ production: true, serverUrl: undefined });
    expect(prod.official).toBeNull();
    expect(prod.available).toBe(false);
    expect(liveServerPolicy({ production: true, serverUrl: "   " }).available).toBe(false);
    expect(liveUrlRefusal(prod, "https://civ.example.org")).toMatch(/no live server/);
  });
});

describe("header content security policy", () => {
  const vercelConfig: unknown = JSON.parse(vercelText);

  it("names only the configured server, its wss origin and the Anthropic API", () => {
    const header = headerContentSecurityPolicy("https://civ.example.org");
    expect(header).toContain(`connect-src 'self' ${ANTHROPIC_API_ORIGIN} https://civ.example.org wss://civ.example.org;`);
    expect(header).toMatch(/frame-ancestors 'none'$/);
    expect(header).not.toMatch(/connect-src[^;]* https: /);
    expect(header).not.toMatch(/ wss:[ ;]/);
  });

  it("falls back to the official server when the build has none", () => {
    expect(headerContentSecurityPolicy(undefined)).toBe(headerContentSecurityPolicy(OFFICIAL_SERVER_URL));
    expect(headerContentSecurityPolicy(" ")).toContain("wss://civ-server-production.up.railway.app");
  });

  it("matches the header shipped in vercel.json for the official server", () => {
    expect(vercelHeaderPolicies(vercelConfig)).toEqual([headerContentSecurityPolicy(OFFICIAL_SERVER_URL)]);
    expect(headerPolicyDrift(vercelConfig, OFFICIAL_SERVER_URL)).toBeNull();
    expect(headerPolicyDrift(vercelConfig, undefined)).toBeNull();
  });

  it("stops the build when the server moves but vercel.json does not", () => {
    expect(headerPolicyDrift(vercelConfig, "https://civ.example.org")).toMatch(/does not match VITE_CIV_SERVER_URL/);
    expect(headerPolicyDrift({ headers: [] }, OFFICIAL_SERVER_URL)).toMatch(/no Content-Security-Policy header/);
    expect(headerPolicyDrift(null, OFFICIAL_SERVER_URL)).toMatch(/no Content-Security-Policy header/);
  });
});
