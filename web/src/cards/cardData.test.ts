import { describe, expect, it } from "vitest";
import type { CitizenDetail, CivEvent, Settlement } from "../sim/types";
import { bestFriend, cardContent, cardFileName, enemy, eraCard, eventCard, settlementCard, splitQuote, tellingMemory, traitWords, type CardWorld } from "./cardData";

const settlement = (overrides: Partial<Settlement>): Settlement => ({
  id: 1,
  name: "Thornmoor",
  leader: 7,
  rule: "ShareFood",
  population: 12,
  food: 40,
  wood: 3,
  stone: 1,
  x: 10,
  y: 10,
  awareness: 0,
  factions: { prophets: 0, contrarians: 0 },
  culture: { motto: "We endure", festival_season: "Autumn", taboo: "Wood" },
  relations: [],
  policy: { research_vs_food: 0.8, share_vs_hoard: 0.8, teach_vs_work: 0.5, explore_vs_stay: 0.2, build_vs_gather: 0.5 },
  records: 0,
  library: [],
  parent: null,
  ...overrides,
});

const event = (overrides: Partial<CivEvent>): CivEvent => ({ id: 1, tick: 1500, kind: "SettlementFounded", text: "Stonemere was founded", citizens: [], x: 40, y: 12, ...overrides });

const world: CardWorld = {
  frame: {
    tick: 3000,
    year: 5,
    citizens: [
      { id: 7, x: 10, y: 10, occupation: "Leader", goal: "Idle", health: 90, hunger: 10, energy: 80, age: 34, settlement: 1, agent: false, name: "Golu" },
      { id: 9, x: 41, y: 12, occupation: "Farmer", goal: "Idle", health: 90, hunger: 10, energy: 80, age: 20, settlement: 2, agent: true, name: "Sado" },
    ],
    settlements: [settlement({}), settlement({ id: 2, name: "Stonemere", x: 42, y: 12, parent: 1, leader: 9, culture: null, policy: null, rule: null })],
  },
  names: { 3: "Nin" },
  events: [event({ id: 2, kind: "Birth", text: "Sado was born", citizens: [9], tick: 30 })],
  populationSamples: [
    { tick: 0, population: 30 },
    { tick: 800, population: 44 },
    { tick: 2900, population: 60 },
  ],
};

const detail = (overrides: Partial<CitizenDetail>): CitizenDetail =>
  ({
    id: 7,
    name: "Golu",
    age: 34,
    sex: "Male",
    health: 90,
    energy: 80,
    hunger: 10,
    personality: { sociability: 0.9, ambition: 0.7, curiosity: 0.6, aggression: 0.1, generosity: 0.5 },
    skills: {},
    inventory: { food: 0, wood: 0, stone: 0 },
    relationships: [
      { id: 9, name: "Sado", affinity: -60 },
      { id: 3, name: "Nin", affinity: 70 },
      { id: 4, name: "Pev", affinity: 20 },
    ],
    memories: [
      { tick: 100, kind: "Ate", text: "Ate berries" },
      { tick: 900, kind: "Rivalry", text: "Sado took my patch of berries" },
      { tick: 2000, kind: "Talked", text: "Talked with Nin" },
    ],
    occupation: "Leader",
    goal: "Idle",
    home: null,
    settlement: 1,
    controller: "Rule",
    alive: true,
    ...overrides,
  }) as CitizenDetail;

describe("card data", () => {
  it("reads a citizen in the world's own words", () => {
    const card = cardContent({ kind: "citizen", id: 7 }, detail({}), [], world);
    expect(card.title).toBe("Golu");
    expect(card.subtitle).toBe("34, leader of Thornmoor");
    expect(card.quote).toBe("“Sado took my patch of berries”");
    expect(card.facts).toEqual([
      { label: "Nature", value: "sociable, ambitious, gentle" },
      { label: "Best friend", value: "Nin" },
      { label: "Enemy", value: "Sado" },
    ]);
    expect(card.year).toBe(5);
  });

  it("falls back to a summary card with the latest event about them", () => {
    const card = cardContent({ kind: "citizen", id: 9 }, detail({}), [], world);
    expect(card.overline).toBe("Outside agent");
    expect(card.subtitle).toBe("20, leader of Stonemere");
    expect(card.quote).toBe("“Sado was born”");
    expect(card.facts).toEqual([]);
  });

  it("picks traits, friends, enemies and telling memories", () => {
    expect(traitWords({ sociability: 50, ambition: 50, curiosity: 90, aggression: 20, generosity: 30 })).toEqual(["curious", "gentle"]);
    expect(traitWords(null)).toEqual([]);
    expect(bestFriend([{ id: 1, name: "A", affinity: -5 }])).toBeNull();
    expect(enemy([{ id: 1, name: "A", affinity: 5 }])).toBeNull();
    expect(tellingMemory([{ tick: 1, kind: "Ate", text: "x" }, { tick: 2, kind: "SomethingNew", text: "new" }])?.text).toBe("new");
    expect(tellingMemory([{ tick: 1, kind: "Paired", text: "a" }, { tick: 5, kind: "Paired", text: "b" }])?.text).toBe("b");
  });

  it("places an event near its settlement", () => {
    const card = eventCard(event({ citizens: [9] }), world);
    expect(card.overline).toBe("Settlement founded");
    expect(card.title).toBe("Stonemere was founded");
    expect(card.facts).toEqual([
      { label: "When", value: "Year 3" },
      { label: "Near", value: "Stonemere" },
      { label: "Who", value: "Sado" },
    ]);
  });

  it("uses the core's title and drama tag for event cards", () => {
    const card = eventCard(event({ kind: "FamineDilemma", title: "Famine dilemma", drama: 75, drama_tag: "taboo", citizens: [] }), world);
    expect(card.overline).toBe("Famine dilemma · A taboo");
    const plain = eventCard(event({ kind: "WonderCompleted", title: "Wonder completed", drama_tag: "wonder" }), world);
    expect(plain.overline).toBe("Wonder completed · A wonder");
  });

  it("names a citizen's house, sworn rival and master", () => {
    const lore: CardWorld = {
      ...world,
      frame: {
        ...(world.frame as NonNullable<CardWorld["frame"]>),
        citizens: (world.frame?.citizens ?? []).map((entry) => (entry.id === 7 ? { ...entry, house: 4 } : entry)),
        houses: [{ id: 4, name: "House Golu", founder: 7, head: 7, settlement: 1, members: 3, founded_year: 2, grudges: [] }],
        rivalries: [{ a: 9, b: 7, score: -80, since_year: 3, cause: "a berry patch" }],
      },
    };
    const facts = cardContent({ kind: "citizen", id: 7 }, null, [], lore).facts;
    expect(facts).toContainEqual({ label: "Head of", value: "House Golu" });
    expect(facts).toContainEqual({ label: "Sworn rival", value: "Sado" });
  });

  it("puts a settlement's taboo and standing wonders on its card", () => {
    const lore: CardWorld = {
      ...world,
      frame: {
        ...(world.frame as NonNullable<CardWorld["frame"]>),
        settlements: [settlement({ culture: { motto: "We endure", festival_season: "Autumn", taboo: "Wood", food_taboo: "Fish", food_taboo_since_year: 3, lines: ['Motto: "We endure".', "Fish has been taboo here since Year 3, refused even in hunger.", "They hold a feast every autumn."] } })],
        wonders: [{ id: 1, kind: "StoneCircle", name: "Stone Circle of Golu", settlement: 1, builder: 1, x: 1, y: 1, phase: "Complete", progress: 100, patron: 7, started_year: 1, completed_year: 3, ruined_year: null }],
      },
    };
    const card = settlementCard(1, lore);
    expect(card.facts).toContainEqual({ label: "Taboo", value: "Fish has been taboo here since Year 3" });
    expect(card.facts).toContainEqual({ label: "Wonder", value: "Stone Circle of Golu" });
    expect(card.lines).toEqual(["They hold a feast every autumn.", "Its rule: share the stores with all"]);
  });

  it("describes a settlement's way of life", () => {
    const card = settlementCard(1, world);
    expect(card.quote).toBe("“We endure”");
    expect(card.facts).toEqual([
      { label: "People", value: "12" },
      { label: "Led by", value: "Golu" },
    ]);
    expect(card.lines).toEqual(["Shares food, curious, stays home", "Will not trade wood", "Celebrates in autumn", "Its rule: share the stores with all"]);
    expect(settlementCard(2, world).facts).toContainEqual({ label: "Founded from", value: "Thornmoor" });
    expect(settlementCard(99, world).title).toBe("A settlement now gone");
  });

  it("spans an era from the chronicle", () => {
    const chronicle = [
      { tick: 10, era: "Stone", title: "Founding", text: "Thornmoor is founded." },
      { tick: 800, era: "Agrarian", title: "EraReached", text: "" },
      { tick: 2200, era: "Agrarian", title: "Literacy", text: "Literacy reached." },
    ];
    const card = eraCard("Agrarian", chronicle, world);
    expect(card.title).toBe("The Agrarian era");
    expect(card.facts).toEqual([
      { label: "Years", value: "Years 2 to 5" },
      { label: "Population peak", value: "60" },
    ]);
    expect(card.lines).toEqual(["Year 2: Era reached", "Year 4: Literacy reached."]);
    expect(eraCard("Stone", chronicle, world).facts[0]).toEqual({ label: "Years", value: "Years 1 to 2" });
    expect(eraCard("Bronze", chronicle, world).subtitle).toBe("The chronicle has nothing for this era yet");
  });

  it("names the file after the card", () => {
    expect(cardFileName(settlementCard(1, world), "9:16")).toBe("tiny-civ-settlement-thornmoor-9x16.png");
  });
});

describe("round 4 cards", () => {
  it("lifts the quoted words of a ceremony into the card's quote", () => {
    const card = eventCard(
      event({ kind: "NetCeremony", text: "The Net ceremony in Larkbrook: 3 answers, and the people chose Agent Wren's (9 of 14 voices): \"Dig the canal before the flood\"", citizens: [9] }),
      world,
    );
    expect(card.overline.startsWith("The Net ceremony")).toBe(true);
    expect(card.quote).toBe("“Dig the canal before the flood”");
    expect(card.title).toBe("The Net ceremony in Larkbrook: 3 answers, and the people chose Agent Wren's (9 of 14 voices)");
  });

  it("keeps long quotes short and plain events whole", () => {
    const long = "x".repeat(400);
    const card = eventCard(event({ kind: "DiaryFound", text: `Wren's diary was found among their things, 4 pages: "${long}"` }), world);
    expect(card.quote?.length).toBeLessThanOrEqual(182);
    expect(card.quote?.endsWith("…”")).toBe(true);
    const sky = eventCard(event({ kind: "SkyDecided", text: "The sky has decided: rain over Larkbrook (14 of 20 voices)" }), world);
    expect(sky.quote).toBeNull();
    expect(sky.title).toBe("The sky has decided: rain over Larkbrook (14 of 20 voices)");
    expect(splitQuote("no quotes here")).toEqual({ body: "no quotes here", quote: null });
  });

  it("makes an epitaph card from an ending", () => {
    const card = cardContent(
      { kind: "epitaph", ending: { kind: "Archive", title: "Ending: Archive", year: 87, tick: 62000, ceremony: "In Larkbrook they sealed the archive.", epitaph: "Here lived the people who wrote things down." }, place: "Larkbrook" },
      null,
      [],
      world,
    );
    expect(card.kind).toBe("epitaph");
    expect(card.quote).toBe("“Here lived the people who wrote things down.”");
    expect(card.subtitle).toBe("The world of Larkbrook");
    expect(card.facts[0]).toEqual({ label: "When", value: "Year 87" });
    expect(card.lines).toEqual(["In Larkbrook they sealed the archive."]);
  });
});
