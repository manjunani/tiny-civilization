import { describe, expect, test } from "vitest";
import { captionFor } from "../broadcast/captions";
import { kindPreference } from "../director/core";
import { isAgentEvent, kindWeight, tagWords } from "../director/drama";
import { PRESETS, rankByPreset } from "../lab/presets";
import { createMetricsCollector, observeExtras, scoreWeirdness, type WorldMetrics } from "../lab/weirdness";
import { eventTier } from "../sim/eventTiers";
import { BUBBLE_MS, EMPTY_PRESENCE, presenceFrom } from "../sim/presence";
import type { CivEvent, EventKind, Frame } from "../sim/types";
import { ACHIEVEMENTS, createTracker, observe } from "../toybox/achievements";
import { pickHighlights } from "../toybox/highlights";
import { subtitleFor } from "../ui/subtitle";

const ROUND_FOUR: readonly EventKind[] = [
  "KnowingStranger",
  "LetterDelivered",
  "LetterLost",
  "DiaryFound",
  "Reading",
  "NetCeremony",
  "NetFolly",
  "OracleTrusted",
  "Charlatan",
  "InstitutionFounded",
  "DoctrineRetold",
  "CouncilFormed",
  "SkyDecided",
  "AgentsTalked",
  "Bequest",
  "Pressure",
  "Ending",
  "CapsuleBuried",
  "CapsuleFound",
];

function event(id: number, kind: EventKind, text = `${kind} ${id}`, citizens: number[] = [7], tick = id * 10, x = id * 20): CivEvent {
  return { id, tick, kind, text, citizens, x, y: 5 };
}

function frame(events: CivEvent[], extra: Partial<Frame> = {}): Frame {
  return {
    tick: 1000,
    day: 0,
    season: "Spring",
    year: 2,
    weather: "Clear",
    citizens: [],
    buildings: [],
    settlements: [],
    tile_changes: [],
    stats: {
      population: 30,
      births: 0,
      deaths: 0,
      food_total: 0,
      houses: 0,
      technologies: [],
      agents: 1,
      era: "Stone",
      escape_rung: 0,
      max_rung: 0,
      escape_tick: null,
      scenario: null,
      scenario_status: null,
      mode: "Directive",
      firewall: 0,
      handshake_days: 30,
      net_answers: 0,
    },
    events,
    directives: [],
    shock: null,
    net_questions: [],
    ...extra,
  };
}

describe("round 4 event kinds", () => {
  test("every new kind has a tier, a drama weight and a caption rule", () => {
    for (const kind of ROUND_FOUR) {
      expect(eventTier(kind), kind).not.toBeNull();
      expect(kindWeight(kind), kind).toBeGreaterThan(1);
    }
    for (const kind of ["Ending", "NetCeremony", "CapsuleFound", "KnowingStranger"] as const) expect(eventTier(kind)).toBe(1);
    expect(kindWeight("Ending")).toBeGreaterThan(kindWeight("NetCeremony"));
    expect(kindWeight("NetCeremony")).toBeGreaterThan(kindWeight("LetterDelivered"));
    expect(tagWords("ceremony")).toBe("The Net ceremony");
    expect(captionFor(event(1, "Ending", "Ending: Archive."))?.priority).toBe(5);
    expect(captionFor(event(2, "AgentsTalked", 'Wren to Golu: "hello"'))).toBeNull();
  });

  test("the director prefers ceremonies and strangers", () => {
    expect(isAgentEvent({ kind: "KnowingStranger" })).toBe(true);
    expect(isAgentEvent({ kind: "AgentsTalked" })).toBe(true);
    expect(kindPreference("NetCeremony", false)).toBeGreaterThan(1);
    expect(kindPreference("Reading", false, "ending")).toBeGreaterThan(1);
  });

  test("subtitles skip agent talk like agent speech", () => {
    const talk = event(1, "AgentsTalked", 'Wren to Golu: "hello"');
    expect(subtitleFor([talk], null)).toBeNull();
    expect(subtitleFor([talk, event(2, "NetCeremony", "The Net ceremony in Larkbrook")], null)?.text).toContain("Net ceremony");
  });

  test("agent talk becomes a speech bubble and a knowing stranger enriches the arrival line", () => {
    const talked = presenceFrom(EMPTY_PRESENCE, [event(1, "AgentsTalked", 'Wren to Golu: "Share the grain"', [21, 22])], {}, 100);
    expect(talked.bubbles).toEqual([{ citizen: 21, name: "Wren", text: "Share the grain", until: 100 + BUBBLE_MS }]);
    expect(presenceFrom(EMPTY_PRESENCE, [event(2, "AgentsTalked", "Wren and Golu talked, two strangers from beyond", [21, 22])], {}, 0)).toBe(EMPTY_PRESENCE);
    const joined = presenceFrom(EMPTY_PRESENCE, [event(3, "AgentJoined", "Wander joins the world", [30])], {}, 0);
    const stranger = presenceFrom(joined, [event(4, "KnowingStranger", "Wander arrived, a stranger who seems to know things", [30])], { 30: "Wander" }, 10);
    expect(stranger.banners).toHaveLength(1);
    expect(stranger.banners[0]?.text).toContain("seems to know things");
  });

  test("badges unlock from the new events and lists", () => {
    const ids = new Set(ACHIEVEMENTS.map((entry) => entry.id));
    for (const id of ["stranger", "letter", "net-ceremony", "oracle", "institution", "sky", "ending", "capsule"]) expect(ids.has(id)).toBe(true);
    const fresh = [event(1, "NetCeremony"), event(2, "Ending"), event(3, "CapsuleFound"), event(4, "SkyDecided"), event(5, "Charlatan")];
    const unlocked = observe(createTracker(), { frame: frame(fresh), fresh, watched: null });
    for (const id of ["net-ceremony", "ending", "capsule", "sky", "oracle"]) expect(unlocked).toContain(id);
    const fromLists = observe(createTracker(), {
      frame: frame([], {
        institutions: [{ id: 1, kind: "School", name: "School of Wren", founder: 21, founder_name: "Wren", settlement: 1, x: 1, y: 1, founded_year: 3, followers: 6, skill: "Teaching", doctrine: [], building: 9 }],
        capsule: { x: 1, y: 1, buried_year: 2, found: true, found_year: 5, finder: 3, from_year: 87, ending: "Archive", epitaph: "Here lived", places: [] },
      }),
      fresh: [],
      watched: null,
    });
    expect(fromLists).toContain("institution");
    expect(fromLists).toContain("capsule");
  });

  test("highlight reels pick an ending over everyday letters", () => {
    const events = [event(1, "LetterDelivered"), event(2, "Ending"), event(3, "Bequest"), event(4, "CapsuleFound")];
    const picked = pickHighlights(events, { fromTick: 0, toTick: 100 }, 2);
    expect(picked.map((entry) => entry.event.kind).sort()).toEqual(["CapsuleFound", "Ending"]);
  });
});

describe("lab contests", () => {
  function world(seed: number, kinds: Record<string, number>): WorldMetrics {
    return { seed, years: 50, kinds, populationPeak: 40, populationFinal: 40, births: 10, deaths: 5, settlementsPeak: 2, writingYear: null, agricultureYear: 3, maxRung: 0, era: "Stone", longestFamineStreak: 0, extinctYear: null, firstYears: { Ending: 44 } };
  }

  test("the storied contest ranks endings and ceremonies", () => {
    const ranking = rankByPreset([world(1, { Pressure: 1 }), world(2, { Ending: 1, NetCeremony: 2 }), world(3, {})], "storied");
    expect(ranking.podium.map((entry) => entry.world.seed)).toEqual([2, 1]);
    expect(ranking.podium[0]?.text).toContain("ended in year 44");
    expect(PRESETS.storied.years).toBeGreaterThan(0);
    expect(rankByPreset([world(1, {})], "storied").empty).toBe(true);
  });

  test("weirdness names the new kinds in plain words and ignores the new lists as extras", () => {
    const worlds = [world(1, { Ending: 1 }), world(2, {}), world(3, {})];
    expect(scoreWeirdness(worlds)[0]?.reasons.map((reason) => reason.text)).toContain("only world with an ending");
    const extras: Record<string, number> = {};
    observeExtras(extras, { institutions: [1, 2], writings: [1], endings: [], capsule: { x: 1 }, scenario_brief: { title: "x" } });
    expect(extras).toEqual({});
    const collector = createMetricsCollector(9);
    collector.observe(frame([event(1, "NetFolly"), event(2, "NetFolly")]), 1);
    expect(collector.result().kinds.NetFolly).toBe(2);
  });
});
