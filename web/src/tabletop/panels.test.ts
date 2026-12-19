import { describe, expect, it } from "vitest";
import { fixtureCosmos } from "../cosmos/fixtures";
import type { OrganismDetail } from "../origin/types";
import type { CivEvent } from "../sim/types";
import type { DnaEntry } from "../story/contract";
import { BANNER_MS, BannerClock } from "./panels/feed";
import {
  MIN_TEXT_PX,
  minFontPx,
  PANEL_MAX_REDRAWS_PER_SECOND,
  PANEL_REFERENCE_W_M,
  PANEL_TEXTURE_W,
  PANEL_TILT_DEG,
  PanelThrottle,
  panelLayout,
  panelTypeScale,
  panelWidthFor,
  physicalTextMm,
  wrapText,
} from "./panels/layout";
import { inspectorPanelModel, tickerPanelModel, timePanelModel, type TimeInput } from "./panels/models";

const measure = (value: string) => value.length * 10;

function event(id: number, kind: CivEvent["kind"], text: string, x = 0, y = 0): CivEvent {
  return { id, tick: id, kind, text, citizens: [], x, y };
}

function timeInput(overrides: Partial<TimeInput> = {}): TimeInput {
  return {
    mode: "earth",
    scaleView: "earth",
    playing: true,
    speedLabel: "Days",
    season: "Spring",
    year: 12,
    earth: { population: 42, food: 310.4, houses: 9, settlements: 2 },
    kardashev: null,
    cosmos: null,
    universes: 0,
    origin: null,
    note: null,
    ...overrides,
  };
}

describe("panel layout", () => {
  it("puts three tilted panels side by side beyond the far edge", () => {
    const panels = panelLayout(0.96, 0.36);
    expect(panels.map((panel) => panel.id)).toEqual(["time", "ticker", "inspector"]);
    for (const panel of panels) {
      expect(panel.tiltDeg).toBe(PANEL_TILT_DEG);
      expect(panel.width).toBeLessThanOrEqual(PANEL_REFERENCE_W_M);
      const tilt = (panel.tiltDeg * Math.PI) / 180;
      const nearEdgeZ = panel.z + (panel.height / 2) * Math.sin(tilt);
      expect(nearEdgeZ).toBeLessThanOrEqual(-0.18);
      expect(panel.y - (panel.height / 2) * Math.cos(tilt)).toBeCloseTo(0, 9);
    }
    const [left, centre, right] = panels as [(typeof panels)[0], (typeof panels)[0], (typeof panels)[0]];
    expect(centre.x).toBe(0);
    expect(left.x + left.width / 2).toBeLessThanOrEqual(centre.x - centre.width / 2);
    expect(centre.x + centre.width / 2).toBeLessThanOrEqual(right.x - right.width / 2);
  });

  it("keeps panels within reach on a small island table", () => {
    const panels = panelLayout(0.5, 0.5);
    const span = (panels.at(-1)?.x ?? 0) + (panels.at(-1)?.width ?? 0) / 2;
    expect(span).toBeLessThanOrEqual(0.6);
    expect(panelWidthFor(0.5)).toBeGreaterThanOrEqual(0.28);
  });

  it("never draws text under 28 px on a 1024 px texture across 0.4 m", () => {
    expect(minFontPx(0.4)).toBe(MIN_TEXT_PX);
    for (const width of [0.28, 0.3, 0.35, 0.4]) {
      const type = panelTypeScale(width);
      expect(Math.min(type.small, type.body, type.title, type.display)).toBeGreaterThanOrEqual(MIN_TEXT_PX);
      expect(physicalTextMm(type.small, width)).toBeGreaterThanOrEqual(physicalTextMm(MIN_TEXT_PX, PANEL_REFERENCE_W_M, PANEL_TEXTURE_W) - 1e-9);
    }
  });

  it("wraps words, breaks long words and ellipsises overflow", () => {
    expect(wrapText("one two three four", 100, measure)).toEqual(["one two", "three four"]);
    expect(wrapText("abcdefghijkl", 50, measure)).toEqual(["abcde", "fghij", "kl"]);
    expect(wrapText("one two three four five six", 90, measure, 2)).toEqual(["one two", "three…"]);
    expect(wrapText("", 90, measure)).toEqual([]);
  });

  it("redraws at most four times a second", () => {
    const throttle = new PanelThrottle();
    let draws = 0;
    for (let t = 0; t < 1000; t += 10) {
      throttle.markDirty();
      if (throttle.shouldDraw(t)) draws += 1;
    }
    expect(PANEL_MAX_REDRAWS_PER_SECOND).toBe(4);
    expect(draws).toBeLessThanOrEqual(4);
    expect(throttle.shouldDraw(5000)).toBe(true);
    expect(throttle.shouldDraw(6000)).toBe(false);
  });

  it("shows a banner for a while, then lets it go", () => {
    const clock = new BannerClock();
    expect(clock.visible(null, 0)).toBe(false);
    expect(clock.visible(3, 100)).toBe(true);
    expect(clock.visible(3, 100 + BANNER_MS - 1)).toBe(true);
    expect(clock.visible(3, 100 + BANNER_MS)).toBe(false);
    expect(clock.visible(4, 100 + BANNER_MS)).toBe(true);
  });
});

describe("panel models", () => {
  it("shows the date, speed and people on Earth", () => {
    const model = timePanelModel(timeInput());
    expect(model.heading).toBe("Earth");
    expect(model.date).toBe("Spring, Year 12");
    expect(model.speed).toBe("Days");
    expect(model.chips.map((chip) => chip.label)).toEqual(["People", "Settlements", "Food", "Houses"]);
    expect(timePanelModel(timeInput({ playing: false })).speed).toBe("Paused");
  });

  it("adds the Kardashev bar and switches chips with the scale tier", () => {
    const tier1 = fixtureCosmos(1);
    const planet = timePanelModel(timeInput({ scaleView: "planet", cosmos: tier1, kardashev: tier1.kardashev }));
    expect(planet.heading).toBe("Planet · Type I");
    expect(planet.bar?.label).toBe("Type I");
    expect(planet.bar?.value).toBe("1.00");
    expect(planet.chips.map((chip) => chip.label)).toContain("Warming");
    const tier4 = fixtureCosmos(4);
    const universe = timePanelModel(timeInput({ mode: "eons", scaleView: "universe", cosmos: tier4, kardashev: tier4.kardashev }));
    expect(universe.heading).toBe("Eons · Type IV");
    expect(universe.chips.map((chip) => chip.label)).toEqual(["Galaxies", "Captured", "Horizon", "Peak K"]);
    const multiverse = timePanelModel(timeInput({ mode: "eons", scaleView: "multiverse", cosmos: fixtureCosmos(5), universes: 7 }));
    expect(multiverse.chips[0]).toEqual({ label: "Universes", value: "7" });
  });

  it("reads Origin time in ticks and generations", () => {
    const model = timePanelModel(timeInput({ mode: "origin", origin: { tick: 4200, generation: 31, organisms: 5800, species: 12, colonies: 3 }, note: "hello" }));
    expect(model.heading).toBe("Origin");
    expect(model.date).toBe("4,200 ticks · generation 31");
    expect(model.bar).toBeNull();
    expect(model.note).toBe("hello");
  });

  it("puts the banner over the newest tier 1 and 2 events", () => {
    const events = [event(1, "Birth", "A baby"), event(2, "SettlementFounded", "Ashford is founded"), event(3, "EraReached", "The Bronze age")];
    const model = tickerPanelModel({ mode: "earth", banner: events[2] ?? null, events, originEvents: [], kardashevTier: null });
    expect(model.banner?.title).toBe("A new era");
    expect(model.banner?.tone).toBe("gold");
    expect(model.lines).toEqual([
      { text: "The Bronze age", tier: 1 },
      { text: "Ashford is founded", tier: 2 },
    ]);
    const quiet = tickerPanelModel({ mode: "origin", banner: null, events, originEvents: [{ tick: 1, kind: "Split", text: "A lineage split", species: 2 }], kardashevTier: null });
    expect(quiet.lines).toEqual([{ text: "A lineage split", tier: 2 }]);
  });

  it("lists gene chips and the why line for a citizen", () => {
    const dna: DnaEntry[] = [
      { locus: "BOND", alleles: ["warm", "cool"], pair: [1, 0], expressed: "warm", value: 0.7 },
      { locus: "DRIVE", alleles: ["bold", "bold"], pair: [2, 2], expressed: "bold", value: 0.9 },
    ];
    const model = inspectorPanelModel({
      origin: false,
      citizen: { id: 4, name: "Ada", sentence: "Ada, 31, farmer of Ashford" },
      dna,
      why: "Foraging: hungry",
      organism: null,
      organismPending: false,
      hero: null,
    });
    expect(model.title).toBe("Ada");
    expect(model.chips.map((chip) => chip.text)).toEqual(["BOND warm", "DRIVE bold"]);
    expect(model.why).toBe("Foraging: hungry");
    expect(model.empty).toBeNull();
  });

  it("writes an organism's rules as sentences with how often they fire", () => {
    const organism: OrganismDetail = {
      id: 1,
      species: 3,
      speciesName: "Drifter",
      generation: 12,
      energy: 40.4,
      age: 90,
      body: [{ key: "size", label: "Size", value: 0.5 }],
      rules: [
        { text: "When light is high, make food.", firedCount: 12, isNew: false },
        { text: "When a neighbour is small, eat it.", firedCount: 0, isNew: true },
        { text: "When full, split.", firedCount: 0, isNew: false },
      ],
      parentSpecies: 2,
      colonyMembers: [],
      x: 1,
      y: 2,
    };
    const model = inspectorPanelModel({ origin: true, citizen: null, dna: null, why: null, organism, organismPending: false, hero: null });
    expect(model.title).toBe("Drifter");
    expect(model.rules).toEqual([
      { text: "When light is high, make food.", note: "12×" },
      { text: "When a neighbour is small, eat it.", note: "new" },
      { text: "When full, split.", note: "never fired" },
    ]);
    expect(inspectorPanelModel({ origin: true, citizen: null, dna: null, why: null, organism: null, organismPending: true, hero: null }).empty).toBe("Looking at that cell…");
  });
});
