import { describe, expect, it } from "vitest";
import type { WorldSettings } from "../store";
import { liveShareUrl, parseLaunchSearch, withoutLaunchParams, worldShareUrl } from "./deepLink";

const BASE = "https://civ.example/";

describe("deep links", () => {
  it("reads live spectator links", () => {
    expect(parseLaunchSearch("?live=1")).toEqual({ live: true, citizen: null, world: null });
    expect(parseLaunchSearch("?live=1&citizen=42")).toEqual({ live: true, citizen: 42, world: null });
    expect(parseLaunchSearch("?live=1&citizen=abc").citizen).toBeNull();
    expect(parseLaunchSearch("?live=0").live).toBe(false);
    expect(parseLaunchSearch("").live).toBe(false);
  });

  it("ignores a citizen without live", () => {
    expect(parseLaunchSearch("?citizen=42")).toEqual({ live: false, citizen: null, world: null });
  });

  it("reads a world link with seed, mode, map and cradle", () => {
    const link = parseLaunchSearch("?seed=123&mode=Freedom&map=Earth&cradle=Nile&citizens=44");
    expect(link.world).toEqual({ seed: 123, settings: { mode: "Freedom", scenario: null, citizens: 44, firewall: 0, map: "Earth", start: "Nile" } });
  });

  it("rejects bad seeds and unknown values", () => {
    expect(parseLaunchSearch("?seed=-4").world).toBeNull();
    expect(parseLaunchSearch("?seed=99999999999").world).toBeNull();
    const link = parseLaunchSearch("?seed=7&mode=Chaos&map=Mars&cradle=Atlantis");
    expect(link.world?.settings.mode).toBe("Freedom");
    expect(link.world?.settings.map).toBe("Island");
    expect(link.world?.settings.start).toBeNull();
  });

  it("round-trips a world share URL", () => {
    const settings: WorldSettings = { mode: "Directive", scenario: "Pandemic", citizens: 36, firewall: 20, map: "Earth", start: "TwoRivers" };
    const url = worldShareUrl(`${BASE}?live=1#seed=9&log=x`, 987654, settings);
    expect(url).not.toContain("#");
    expect(url).not.toContain("live=");
    expect(parseLaunchSearch(new URL(url).search).world).toEqual({ seed: 987654, settings });
  });

  it("round-trips a live share URL", () => {
    const url = liveShareUrl(`${BASE}?seed=5`, 42);
    expect(parseLaunchSearch(new URL(url).search)).toEqual({ live: true, citizen: 42, world: null });
    expect(parseLaunchSearch(new URL(liveShareUrl(BASE, null)).search)).toEqual({ live: true, citizen: null, world: null });
  });

  it("strips launch params once they are used", () => {
    expect(withoutLaunchParams(`${BASE}?live=1&citizen=3&other=keep`)).toBe(`${BASE}?other=keep`);
  });
});
