import { describe, expect, it } from "vitest";
import { liveServerPolicy, liveUrlRefusal } from "../sim/liveServer";
import { ANTHROPIC_API_ORIGIN, connectSources, metaContentSecurityPolicy, serverOrigins } from "./csp";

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
