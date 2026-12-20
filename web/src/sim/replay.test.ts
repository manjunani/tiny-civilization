import { describe, expect, it } from "vitest";
import { buildReplayFragment, commandsAllowedIn, parseReplayFragment, settingsFromParams, simVersionWarning } from "./replay";
import type { CommandLogEntry, Config } from "./types";

const LOG: CommandLogEntry[] = [
  { tick: 10, command: { type: "GrantTech", tech: "Internet" } },
  { tick: 20, command: { type: "SetFirewall", value: 40 } },
  { tick: 30, command: { type: "DropFood", x: 4, y: 4, amount: 20 } },
  { tick: 40, command: { type: "Meteor", x: 8, y: 8 } },
];

function config(mode: Config["mode"], map: Config["map"] = "Island", start: Config["start"] = null): Config {
  return { seed: 7, width: 96, height: 64, citizens: 40, ticks_per_year: 960, mode, scenario: null, firewall: 0, map, start };
}

describe("commandsAllowedIn", () => {
  it("keeps only SetFirewall in a Freedom world", () => {
    expect(commandsAllowedIn("Freedom", LOG).map((entry) => entry.command.type)).toEqual(["SetFirewall"]);
  });

  it("keeps every command in a Directive world", () => {
    expect(commandsAllowedIn("Directive", LOG)).toEqual(LOG);
  });
});

describe("parseReplayFragment", () => {
  it("drops GrantTech and influence from a Freedom link", () => {
    const link = parseReplayFragment(buildReplayFragment(config("Freedom"), LOG, 50));
    expect(link?.settings.mode).toBe("Freedom");
    expect(link?.log.map((entry) => entry.command.type)).toEqual(["SetFirewall"]);
  });

  it("keeps GrantTech in a Directive link", () => {
    const link = parseReplayFragment(buildReplayFragment(config("Directive"), LOG, 50));
    expect(link?.log.map((entry) => entry.command.type)).toEqual(["GrantTech", "SetFirewall", "DropFood", "Meteor"]);
  });

  it("treats a link without a mode as Freedom", () => {
    const fragment = buildReplayFragment(config("Directive"), LOG, 50).replace("mode=Directive&", "");
    const link = parseReplayFragment(fragment);
    expect(link?.settings.mode).toBe("Freedom");
    expect(link?.log.map((entry) => entry.command.type)).toEqual(["SetFirewall"]);
  });
});

describe("settingsFromParams", () => {
  it("defaults to Freedom like civ-core", () => {
    expect(settingsFromParams(new URLSearchParams("seed=1")).mode).toBe("Freedom");
  });

  it("reads an old link without a map as the Island it was made on", () => {
    const settings = settingsFromParams(new URLSearchParams("seed=1"));
    expect(settings.map).toBe("Island");
    expect(settings.start).toBeNull();
  });

  it("ignores a start cradle on the Island and unknown cradles", () => {
    expect(settingsFromParams(new URLSearchParams("map=Island&start=Nile")).start).toBeNull();
    expect(settingsFromParams(new URLSearchParams("map=Earth&start=Atlantis")).start).toBeNull();
  });
});

describe("map and start in replay links", () => {
  it("round-trips Earth and the start cradle", () => {
    const link = parseReplayFragment(buildReplayFragment(config("Freedom", "Earth", "Nile"), LOG, 50));
    expect(link?.settings.map).toBe("Earth");
    expect(link?.settings.start).toBe("Nile");
  });

  it("round-trips the Island without a start", () => {
    const fragment = buildReplayFragment(config("Freedom"), LOG, 50);
    expect(fragment).toContain("map=Island");
    expect(fragment).not.toContain("start=");
    expect(parseReplayFragment(fragment)?.settings.map).toBe("Island");
  });
});

describe("simulation version in replay links", () => {
  it("is left out when the core does not report one", () => {
    const fragment = buildReplayFragment(config("Freedom"), [], 100);
    expect(fragment).not.toContain("sim=");
    expect(parseReplayFragment(fragment)?.simVersion).toBeNull();
  });

  it("comes from the config first, then the frame", () => {
    expect(buildReplayFragment({ ...config("Freedom"), sim_version: 3 }, [], 100, 2)).toContain("sim=3");
    const fromFrame = buildReplayFragment(config("Freedom"), [], 100, "4.1");
    expect(fromFrame).toContain("sim=4.1");
    expect(parseReplayFragment(fromFrame)?.simVersion).toBe("4.1");
  });

  it("ignores a malformed version", () => {
    expect(buildReplayFragment(config("Freedom"), [], 100, "<b>")).not.toContain("sim=");
    expect(parseReplayFragment("#seed=1&sim=%3Cb%3E")?.simVersion).toBeNull();
  });
});

describe("saved simulation version warning", () => {
  it("warns only when a saved world's version differs from the running core", () => {
    expect(simVersionWarning("4", 5, "This exhibit")).toBe("This exhibit was made with simulation version 4; this build runs version 5, so the world may differ.");
    expect(simVersionWarning("5", 5, "This seed")).toBeNull();
    expect(simVersionWarning(null, 5, "This seed")).toBeNull();
    expect(simVersionWarning("4", undefined, "This link")).toBeNull();
  });
});
