import { describe, expect, it } from "vitest";
import { captionFor } from "../broadcast/captions";
import { kindPreference } from "../director/core";
import { tagWords } from "../director/drama";
import { PRESETS, rankByPreset } from "../lab/presets";
import { countedResponse, EXPECTED_WASM_BYTES, expectedWasmBytes, progressTotal } from "../sim/civModule";
import { eventTier } from "../sim/eventTiers";
import { normalizeFrame } from "../sim/normalize";
import type { CivEvent, Frame, Settlement, Tie } from "../sim/types";
import { createTracker, observe } from "../toybox/achievements";
import { wasmProgressText } from "../hud/wasmProgress";
import { glidePosition, groundSignature, herdOffsets, nextGlides, roadsSignature, visibleHazards } from "./mapShapes";
import { normalizeRealm, realmSettlementFields } from "./normalize";
import {
  barredCrafts,
  climateNote,
  craftLines,
  craftsOfCitizen,
  faithLine,
  priceLine,
  sicknessLine,
  standingWords,
  tiesOf,
  wealthLine,
  worldTies,
} from "./queries";

function settlement(extra: Partial<Settlement> = {}): Settlement {
  const base = normalizeFrame({ tick: 1, settlements: [{ id: 1, name: "Larkbrook" }] } as unknown as Frame).settlements[0] as Settlement;
  return { ...base, ...extra };
}

const tie = (a: number, b: number, extra: Partial<Tie> = {}): Tie => ({ a, b, kinship: 2, trade: 5, grievance: 1, relation: 0, standing: "Neutral", since_year: null, payer: null, ...extra });

const event = (kind: string, extra: Partial<CivEvent> = {}): CivEvent => ({ id: 1, tick: 10, kind: kind as CivEvent["kind"], text: "Something happened", citizens: [], x: 3, y: 4, ...extra });

describe("round 3 normalizers", () => {
  it("reads every new list and drops malformed entries", () => {
    const realm = normalizeRealm({
      religions: [{ id: 1, name: "The River Mother", kind: "River", deity: "the River Mother", origin: 2, origin_name: "Oakbruk", x: 3, y: 4, founded_year: 5, founder: 9, founder_name: "Don", tenets: ["Bathe at dawn"], followers: [2, 3], temples: 1 }, { id: 2, kind: "Moon", x: 1, y: 1 }],
      caravans: [{ id: 1, kind: "Pilgrims", from: 1, to: 2, x: 5, y: 5, people: 2, progress: 140, sick: true }, { kind: "Caravan" }],
      roads: [[1, 2], { x: 3, y: 4 }, ["a", 1]],
      ties: [{ a: 1, b: 2, kinship: 3, trade: 4, grievance: 9, relation: -140, standing: "War", since_year: 6 }, { a: 1, b: 1 }],
      leagues: [{ id: 1, name: "League of Larkbrook", members: [1, 2, 3], founded_year: 9 }],
      herds: [{ id: 4, kind: "Goats", x: 7, y: 8, size: 12, tamed_by: 1, summer: [1, 1], winter: [2, 2] }],
      hazards: [{ kind: "Drought", x: 1, y: 1, year: 3, active: true, until_year: 6 }, { kind: "Tornado", x: 1, y: 1 }],
      outbreaks: [{ id: 1, settlement: 1, place: "Claybrook", name: "the strangers' cough", x: 1, y: 1, since_year: 4, sick: 3, cases: 5, deaths: 1, quarantine: true, blamed: "Wren" }],
      climate: { desert_crept: 0, sea_rose: 0, droughts: 0 },
      cradle: { x: 9, y: 9, label: "the Yellow River", year: 20, people: 8, settlements: [7], dialect: ["th becomes t"] },
    });
    expect(realm.religions).toHaveLength(1);
    expect(realm.caravans).toEqual([expect.objectContaining({ kind: "Pilgrims", progress: 100, sick: true, leader: null })]);
    expect(realm.roads).toEqual([[1, 2], [3, 4]]);
    expect(realm.ties[0]).toMatchObject({ standing: "War", relation: -100, payer: null });
    expect(realm.ties).toHaveLength(1);
    expect(realm.herds[0]).toMatchObject({ kind: "Goats", summer: [1, 1], tamed_by: 1 });
    expect(realm.hazards).toHaveLength(1);
    expect(realm.outbreaks[0]).toMatchObject({ blamed: "Wren", quarantine: true, ended_year: null });
    expect(realm.climate).toBeNull();
    expect(realm.cradle).toMatchObject({ label: "the Yellow River", contact_year: null });
  });

  it("keeps the same normalized list while the raw list is the same object", () => {
    const roads = [[1, 1]];
    expect(normalizeRealm({ roads }).roads).toBe(normalizeRealm({ roads }).roads);
  });

  it("reads the new settlement fields with safe defaults", () => {
    const fields = realmSettlementFields({ religion: 2, temple: true, currency: "SaltBars", prices: { food: 3, wood: 2, stone: 5 }, wealth_spread: 130, defences: "Levee", camp: [4, 5], crafts: [{ craft: "Terraces", barred: "Irrigation", since_year: 4, inventor: 7, inventor_name: "Peia", holders: [7, 8] }, { craft: "Alchemy" }] });
    expect(fields).toMatchObject({ religion: 2, temple: true, currency: "SaltBars", wealth_spread: 100, defences: ["Levee"], camp: [4, 5], quarantine: false, league: null });
    expect(fields.crafts).toHaveLength(1);
    expect(realmSettlementFields({}).currency).toBeNull();
  });
});

describe("realm words", () => {
  it("describes faith, money, wealth and sickness in plain words", () => {
    const religion = normalizeRealm({ religions: [{ id: 1, name: "the Green Hearth", kind: "Earth", deity: "the Green Mother", x: 1, y: 1, followers: [1] }] }).religions[0] ?? null;
    expect(faithLine(settlement({ temple: true, priests: 2 }), religion)).toBe("They follow the Green Hearth, an earth faith of the Green Mother, at a temple of their own; 2 priests keep the rites.");
    expect(priceLine(settlement({ currency: "Shells", prices: { food: 3, wood: 2, stone: 4 } }))).toBe("Ten food costs 3, ten wood 2, ten stone 4 cowrie shells.");
    expect(priceLine(settlement())).toBeNull();
    expect(wealthLine(45, "Fen")).toBe("The richest tenth hold 45% of the money. The poor grumble. Fen is the richest.");
    expect(wealthLine(0, null)).toBeNull();
    const outbreak = normalizeRealm({ outbreaks: [{ id: 1, settlement: 1, name: "the shaking fever", x: 1, y: 1, since_year: 4, cases: 5, deaths: 2, blamed: "the traders of Thornmoor" }] }).outbreaks[0] ?? null;
    expect(sicknessLine(settlement({ quarantine: true }), outbreak)).toBe("The shaking fever since Year 4: 5 cases, 2 dead; the paths are closed: no caravans in or out; they blame the traders of Thornmoor.");
    expect(sicknessLine(settlement(), null)).toBeNull();
  });

  it("lists crafts, a lost craft and the path not taken", () => {
    const crafts = realmSettlementFields({ crafts: [{ craft: "Terraces", barred: "Irrigation", since_year: 4, inventor: 7, inventor_name: "Peia", holders: [] }] }).crafts ?? [];
    const lines = craftLines(crafts);
    expect(lines[0]).toMatchObject({ title: "Terrace farming", lost: true });
    expect(lines[0]?.text).toContain("no one keeps it now");
    expect(barredCrafts(crafts)).toEqual(["Irrigation"]);
    const held = craftsOfCitizen([settlement({ crafts: [{ ...crafts[0]!, holders: [7] }] })], 7);
    expect(held[0]).toMatchObject({ inventor: true, lastKeeper: true });
  });

  it("orders ties by standing and words them from either side", () => {
    const ties = [tie(1, 2), tie(1, 3, { standing: "War", since_year: 6 }), tie(3, 1, { standing: "Tribute", payer: 1 }), tie(4, 5, { standing: "Allied" })];
    expect(tiesOf(ties, 1).map((entry) => entry.other)).toEqual([3, 3, 2]);
    expect(worldTies(ties, 2).map((entry) => entry.standing)).toEqual(["War", "Tribute"]);
    expect(standingWords(ties[1]!, 1, "Hollowbruk")).toBe("At war with Hollowbruk since Year 6");
    expect(standingWords(ties[2]!, 1, "Pinedale")).toBe("Pays tribute to Pinedale");
    expect(standingWords(ties[2]!, 3, "Coldwick")).toBe("Takes tribute from Coldwick");
  });

  it("gives a climate note for droughts and drift, and none when calm", () => {
    const hazards = normalizeRealm({ hazards: [{ kind: "Drought", x: 1, y: 1, year: 3, active: true, until_year: 6 }] }).hazards;
    expect(climateNote(null, hazards, 4)).toMatchObject({ short: "Drought · 2y", tone: "bad" });
    expect(climateNote({ desert_crept: 2, sea_rose: 4, droughts: 1 }, [], 4)).toMatchObject({ short: "Sea +4 · Desert +2", tone: "watch" });
    expect(climateNote(null, [], 4)).toBeNull();
  });
});

describe("realm map shapes", () => {
  it("glides caravans between frames and jumps on teleports", () => {
    const caravan = { id: 1, kind: "Caravan" as const, from: 1, to: 2, x: 10, y: 10, people: 2, leader: null, sick: false, progress: 10 };
    let glides = nextGlides(new Map(), [caravan], 1, null);
    glides = nextGlides(glides, [{ ...caravan, x: 12 }], 1, null);
    expect(glidePosition(glides.get(1)!, 0.5)).toEqual({ x: 11, y: 10 });
    glides = nextGlides(glides, [{ ...caravan, x: 40 }], 1, null);
    expect(glidePosition(glides.get(1)!, 0)).toEqual({ x: 40, y: 10 });
    const wrapped = nextGlides(nextGlides(new Map(), [{ ...caravan, x: 255 }], 1, 256), [{ ...caravan, x: 1 }], 1, 256);
    expect(glidePosition(wrapped.get(1)!, 1).x).toBe(257);
    expect(nextGlides(glides, [], 1, null).size).toBe(0);
  });

  it("keeps a stable road signature and herd layout", () => {
    expect(roadsSignature([[1, 2], [3, 4]])).toBe(roadsSignature([[1, 2], [3, 4]]));
    expect(roadsSignature([[1, 2], [3, 4]])).not.toBe(roadsSignature([[1, 2], [3, 5]]));
    expect(herdOffsets({ id: 3, size: 40 })).toEqual(herdOffsets({ id: 3, size: 40 }));
    expect(herdOffsets({ id: 3, size: 40 })).toHaveLength(7);
    expect(herdOffsets({ id: 3, size: 1 })).toHaveLength(3);
  });

  it("shows active droughts and recent disasters only", () => {
    const hazards = normalizeRealm({
      hazards: [
        { kind: "Drought", x: 1, y: 1, year: 2, active: true },
        { kind: "Drought", x: 1, y: 1, year: 2, active: false },
        { kind: "Flood", x: 2, y: 2, year: 9, active: false },
        { kind: "Wildfire", x: 2, y: 2, year: 5, active: false },
        { kind: "Exodus", x: 2, y: 2, year: 10, active: false },
      ],
    }).hazards;
    expect(visibleHazards(hazards, 10).map((hazard) => hazard.kind)).toEqual(["Drought", "Flood"]);
    expect(groundSignature(visibleHazards(hazards, 10), [], [settlement({ quarantine: true })], null, 10)).toContain("|q1:");
  });
});

describe("round 3 events in the director, captions, Lab and badges", () => {
  it("makes omens and battles tier-1 moments and keeps holy days quiet", () => {
    expect(eventTier("Omen")).toBe(1);
    expect(eventTier("Battle")).toBe(1);
    expect(eventTier("FaithBorn")).toBe(2);
    expect(eventTier("HolyDay")).toBe(3);
  });

  it("favours war, contact and omens in the director and words their tags", () => {
    expect(kindPreference("Battle", false)).toBeGreaterThan(kindPreference("RoadWorn", false));
    expect(kindPreference("Anything", false, "contact")).toBeGreaterThan(1);
    expect(tagWords("holy-day")).toBe("A holy day");
    expect(tagWords("quake")).toBe("Earthquake");
  });

  it("captions new kinds by core drama and skips holy days", () => {
    expect(captionFor(event("FirstContact", { drama: 90, title: "First contact" }))).toMatchObject({ title: "First contact", priority: 5 });
    expect(captionFor(event("Flood", { drama: 70 }))).toMatchObject({ tone: "death", title: "Flood" });
    expect(captionFor(event("HolyDay", { drama: 25 }))).toBeNull();
  });

  it("ranks Lab worlds by wars, faiths, sickness and disasters", () => {
    const world = (seed: number, kinds: Record<string, number>) => ({ seed, years: 40, kinds, populationPeak: 1, populationFinal: 1, births: 0, deaths: 0, settlementsPeak: 1, writingYear: null, agricultureYear: null, maxRung: 0, era: "Stone", longestFamineStreak: 0, extinctYear: null });
    const worlds = [world(1, { War: 1, Battle: 4 }), world(2, { FaithBorn: 2, FaithSchism: 1 }), world(3, { Flood: 2, Exodus: 1, Outbreak: 1 })];
    expect(rankByPreset(worlds, "war").podium.map((entry) => entry.world.seed)).toEqual([1]);
    expect(rankByPreset(worlds, "faith").podium[0]?.text).toBe("2 faiths born · 1 schism");
    expect(rankByPreset(worlds, "disasters").podium[0]?.text).toBe("3 disasters · 1 exodus");
    expect(rankByPreset(worlds, "plague").podium.map((entry) => entry.world.seed)).toEqual([3]);
    expect(PRESETS.war.empty.length).toBeGreaterThan(0);
  });

  it("unlocks the new badges from events and lists", () => {
    const tracker = createTracker();
    const base = normalizeFrame({ tick: 100, settlements: [] } as unknown as Frame);
    observe(tracker, { frame: base, fresh: [], watched: null });
    const frame = normalizeFrame({ tick: 200, settlements: [{ id: 1, name: "A", currency: "Beads", quarantine: true }], leagues: [{ id: 1, name: "L", members: [1] }] } as unknown as Frame);
    const unlocked = observe(tracker, { frame, fresh: [event("War"), event("Peace", { id: 2 }), event("FirstContact", { id: 3 }), event("Wildfire", { id: 4 })], watched: null });
    expect(unlocked).toEqual(expect.arrayContaining(["coin", "war-peace", "league", "plague", "far-people", "disaster", "contact"]));
  });
});

describe("civ.wasm progress", () => {
  it("estimates the total when the body is compressed", () => {
    expect(progressTotal("650000", "gzip", 10)).toBe(EXPECTED_WASM_BYTES);
    expect(progressTotal("2000", null, 10)).toBe(2000);
    expect(progressTotal(null, null, 3_000_000)).toBe(3_000_000);
    expect(wasmProgressText(950_000, 1_900_000, false)).toEqual({ percent: 50, text: "Loading the world engine… 0.9 of 1.9 MB" });
    expect(wasmProgressText(5, 5, true).text).toBe("World engine ready");
  });

  it("expects the size of the civ.wasm the build was made with", () => {
    expect(EXPECTED_WASM_BYTES).toBe(expectedWasmBytes(__CIV_WASM_BYTES__));
    if (__CIV_WASM_BYTES__ > 0) expect(EXPECTED_WASM_BYTES).toBe(__CIV_WASM_BYTES__);
    expect(expectedWasmBytes(2_190_294)).toBe(2_190_294);
    expect(expectedWasmBytes(0)).toBeGreaterThan(1_000_000);
    expect(expectedWasmBytes(null)).toBe(expectedWasmBytes(0));
  });

  it("counts bytes while passing the body through", async () => {
    const seen: [number, number][] = [];
    const response = countedResponse(new Response(new Uint8Array([0, 97, 115, 109, 1]), { headers: { "content-type": "application/wasm" } }), (loaded, total) => seen.push([loaded, total]));
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(Array.from(bytes)).toEqual([0, 97, 115, 109, 1]);
    expect(seen[seen.length - 1]).toEqual([5, 5]);
    expect(response.headers.get("content-type")).toBe("application/wasm");
  });
});

describe("epics in the chronicle", () => {
  it("collects epics and lost crafts per settlement and the latest craft moments", async () => {
    const { craftMoments, epicRows } = await import("./ui/EpicsBoard");
    const crafts = realmSettlementFields({ crafts: [{ craft: "OralEpic", since_year: 2, holders: [1], epics: ["Tools", "Fire"] }, { craft: "Terraces", since_year: 3, holders: [] }] }).crafts ?? [];
    expect(epicRows([settlement({ crafts })])).toEqual([{ settlement: "Larkbrook", epics: ["Tools", "Fire"], lost: ["Terrace farming"] }]);
    expect(epicRows([settlement()])).toEqual([]);
    const moments = craftMoments([event("EpicSung", { id: 1 }), event("Birth", { id: 2 }), event("CraftLost", { id: 3 })]);
    expect(moments.map((entry) => entry.id)).toEqual([3, 1]);
  });
});
