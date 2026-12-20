import { PODIUM_SIZE, podiumOf, type WorldMetrics } from "./weirdness";

export const PRESET_IDS = ["weird", "hunger", "literacy", "feud", "wonders", "war", "faith", "plague", "disasters", "storied"] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export interface WeirdPreset {
  id: PresetId;
  label: string;
  blurb: string;
  years: number;
  better: "high" | "low";
  empty: string;
  value(world: WorldMetrics): number | null;
  describe(world: WorldMetrics, value: number | null): string;
}

export interface PresetRank {
  world: WorldMetrics;
  value: number | null;
  score: number;
  text: string;
}

export interface PresetPodium {
  podium: PresetRank[];
  rest: PresetRank[];
  empty: boolean;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function extraMatching(world: WorldMetrics, pattern: RegExp, exclude: RegExp | null = null): number | null {
  let best: number | null = null;
  for (const [key, value] of Object.entries(world.extras ?? {})) {
    if (!pattern.test(key) || (exclude && exclude.test(key)) || !Number.isFinite(value)) continue;
    best = best === null ? value : Math.max(best, value);
  }
  return best;
}

function firstYearMatching(world: WorldMetrics, pattern: RegExp): number | null {
  let best: number | null = null;
  for (const [kind, year] of Object.entries(world.firstYears ?? {})) {
    if (!pattern.test(kind) || !Number.isFinite(year)) continue;
    best = best === null ? year : Math.min(best, year);
  }
  return best;
}

function kindCount(world: WorldMetrics, pattern: RegExp): number {
  let total = 0;
  for (const [kind, count] of Object.entries(world.kinds)) if (pattern.test(kind)) total += count;
  return total;
}

const HUNGER_EXTRA = /taboo|starv|hunger|famine_?death/i;
const LITERACY_KINDS = /^RungReached$|Literacy|Literate|School|Library|Letter|Writing/;
const WONDER_EXTRA = /wonder/i;
const RUIN_EXTRA = /ruin|fallen|collapsed/i;
const WAR_KINDS = /^(War|Battle)$/;
const FAITH_KINDS = /^(FaithBorn|FaithSchism)$/;
const PLAGUE_KINDS = /^(Outbreak|Quarantine|Blame)$/;
const DISASTER_KINDS = /^(Flood|Wildfire|Earthquake|DroughtBegan|Exodus)$/;
const STORY_WEIGHTS: Readonly<Record<string, number>> = {
  Ending: 10,
  CapsuleFound: 8,
  NetCeremony: 4,
  NetFolly: 4,
  InstitutionFounded: 4,
  Pressure: 3,
  DiaryFound: 3,
  Reading: 2,
  CouncilFormed: 2,
  OracleTrusted: 3,
  Charlatan: 3,
  ProphecyKept: 2,
  EpicSung: 1,
};

export function storyScore(world: WorldMetrics): number {
  let total = 0;
  for (const [kind, weight] of Object.entries(STORY_WEIGHTS)) total += (world.kinds[kind] ?? 0) * weight;
  return total;
}

export const PRESETS: Readonly<Record<PresetId, WeirdPreset>> = {
  weird: {
    id: "weird",
    label: "Weirdest overall",
    blurb: "How far each world strays from the others, on every measure at once.",
    years: 30,
    better: "high",
    empty: "",
    value: () => null,
    describe: () => "",
  },
  hunger: {
    id: "hunger",
    label: "Most deaths by taboo or famine",
    blurb: "Worlds that starved, whether from bad harvests or from food they would not eat.",
    years: 30,
    better: "high",
    empty: "No world lost anyone to hunger or taboo in this run.",
    value: (world) => extraMatching(world, HUNGER_EXTRA) ?? (world.hungerDeaths ?? 0) + (world.tabooFamines ?? 0) + (world.kinds.Famine ?? 0) / 100,
    describe: (world, value) => {
      const taboo = world.tabooFamines ?? 0;
      const deaths = Math.max(0, Math.floor(value ?? 0) - (extraMatching(world, HUNGER_EXTRA) === null ? taboo : 0));
      const famines = world.kinds.Famine ?? 0;
      const parts = deaths > 0 || taboo === 0 ? [plural(deaths, "death from hunger or taboo", "deaths from hunger or taboo")] : [];
      if (taboo > 0) parts.push(plural(taboo, "famine beside a taboo food", "famines beside a taboo food"));
      if (famines > 0) parts.push(plural(famines, "famine", "famines"));
      return parts.join(" · ");
    },
  },
  literacy: {
    id: "literacy",
    label: "Fastest literacy",
    blurb: "The first world to write things down: Writing, a library or the Literacy rung.",
    years: 40,
    better: "low",
    empty: "No world learned to write in this run.",
    value: (world) => {
      const candidates = [world.writingYear, firstYearMatching(world, LITERACY_KINDS), extraMatching(world, /literacy_?year|first_?writing/i)].filter(
        (value): value is number => value !== null && Number.isFinite(value),
      );
      return candidates.length === 0 ? null : Math.min(...candidates);
    },
    describe: (_world, value) => (value === null ? "never learned to write" : `literate by year ${Math.max(1, Math.round(value))}`),
  },
  feud: {
    id: "feud",
    label: "Longest feud",
    blurb: "Grudges, rivals and nemeses that outlived the quarrel that started them.",
    years: 40,
    better: "high",
    empty: "No feud, rivalry or raid happened in this run.",
    value: (world) => {
      const reported = extraMatching(world, /feud|nemes|rival|grudge/i);
      if (reported !== null && reported > 0) return reported;
      if ((world.feudYears ?? 0) > 0) return world.feudYears ?? 0;
      return kindCount(world, /Raid|Feud|Nemesis|Rival|Grudge|Duel/) / 100;
    },
    describe: (world, value) => {
      const years = world.feudYears ?? 0;
      if (years > 0) return `a feud that lasted ${years.toFixed(years < 10 ? 1 : 0)} years`;
      const count = kindCount(world, /Raid|Feud|Nemesis|Rival|Grudge|Duel/);
      if (count > 0) return plural(count, "raid or quarrel", "raids or quarrels");
      return value !== null && value > 0 ? `feud score ${value.toFixed(1)}` : "no feuds";
    },
  },
  wonders: {
    id: "wonders",
    label: "Most wonders",
    blurb: "Granaries, stone circles, lighthouses and libraries that took years to raise.",
    years: 50,
    better: "high",
    empty: "No world finished a wonder in this run.",
    value: (world) => extraMatching(world, WONDER_EXTRA, RUIN_EXTRA) ?? world.wonders ?? 0,
    describe: (_world, value) => plural(Math.round(value ?? 0), "wonder raised", "wonders raised"),
  },
  war: {
    id: "war",
    label: "Bloodiest wars",
    blurb: "Worlds whose towns went to war and met on the field, again and again.",
    years: 40,
    better: "high",
    empty: "No world went to war in this run.",
    value: (world) => kindCount(world, WAR_KINDS),
    describe: (world) => {
      const wars = world.kinds.War ?? 0;
      const battles = world.kinds.Battle ?? 0;
      const parts = [plural(wars, "war", "wars")];
      if (battles > 0) parts.push(plural(battles, "battle", "battles"));
      return parts.join(" · ");
    },
  },
  faith: {
    id: "faith",
    label: "Most faiths",
    blurb: "Rivers, ancestors and skies made holy, and the schisms that split them.",
    years: 40,
    better: "high",
    empty: "No faith was born in this run.",
    value: (world) => kindCount(world, FAITH_KINDS),
    describe: (world) => {
      const born = world.kinds.FaithBorn ?? 0;
      const split = world.kinds.FaithSchism ?? 0;
      const parts = [plural(born, "faith born", "faiths born")];
      if (split > 0) parts.push(plural(split, "schism", "schisms"));
      if ((world.kinds.Omen ?? 0) > 0) parts.push(plural(world.kinds.Omen ?? 0, "omen", "omens"));
      return parts.join(" · ");
    },
  },
  plague: {
    id: "plague",
    label: "Worst sickness",
    blurb: "Fevers carried by caravans, closed paths, and strangers blamed for it.",
    years: 40,
    better: "high",
    empty: "No sickness broke out in this run.",
    value: (world) => kindCount(world, PLAGUE_KINDS),
    describe: (world) => {
      const outbreaks = world.kinds.Outbreak ?? 0;
      const parts = [plural(outbreaks, "outbreak", "outbreaks")];
      if ((world.kinds.Quarantine ?? 0) > 0) parts.push(plural(world.kinds.Quarantine ?? 0, "quarantine", "quarantines"));
      if ((world.kinds.Blame ?? 0) > 0) parts.push(plural(world.kinds.Blame ?? 0, "stranger blamed", "strangers blamed"));
      return parts.join(" · ");
    },
  },
  disasters: {
    id: "disasters",
    label: "Most disasters",
    blurb: "Floods, wildfires, earthquakes, long droughts and the exoduses they force.",
    years: 50,
    better: "high",
    empty: "No disaster struck in this run.",
    value: (world) => kindCount(world, DISASTER_KINDS),
    describe: (world, value) => {
      const exodus = world.kinds.Exodus ?? 0;
      const parts = [plural(Math.round(value ?? 0), "disaster", "disasters")];
      if (exodus > 0) parts.push(plural(exodus, "exodus", "exoduses"));
      return parts.join(" · ");
    },
  },
  storied: {
    id: "storied",
    label: "Most storied",
    blurb: "Endings, dug-up capsules, pressures, Net ceremonies and the institutions strangers leave behind.",
    years: 50,
    better: "high",
    empty: "Nothing for the story books happened in this run.",
    value: (world) => storyScore(world),
    describe: (world) => {
      const parts: string[] = [];
      const ending = world.firstYears?.Ending;
      if ((world.kinds.Ending ?? 0) > 0) parts.push(ending === undefined ? "reached an ending" : `ended in year ${ending}`);
      if ((world.kinds.CapsuleFound ?? 0) > 0) parts.push("dug up a time capsule");
      if ((world.kinds.Pressure ?? 0) > 0) parts.push(plural(world.kinds.Pressure ?? 0, "pressure", "pressures"));
      if ((world.kinds.NetCeremony ?? 0) > 0) parts.push(plural(world.kinds.NetCeremony ?? 0, "Net ceremony", "Net ceremonies"));
      if ((world.kinds.NetFolly ?? 0) > 0) parts.push(plural(world.kinds.NetFolly ?? 0, "false answer", "false answers"));
      if ((world.kinds.InstitutionFounded ?? 0) > 0) parts.push(plural(world.kinds.InstitutionFounded ?? 0, "institution", "institutions"));
      return parts.length > 0 ? parts.slice(0, 3).join(" · ") : "a quiet history";
    },
  },
};

export function isPresetId(value: unknown): value is PresetId {
  return typeof value === "string" && (PRESET_IDS as readonly string[]).includes(value);
}

function meaningful(preset: WeirdPreset, value: number | null): boolean {
  if (value === null || !Number.isFinite(value)) return false;
  return preset.better === "low" ? true : value > 0;
}

export function rankByPreset(worlds: readonly WorldMetrics[], id: PresetId): PresetPodium {
  if (id === "weird") {
    const { podium, rest } = podiumOf(worlds);
    const map = (entry: (typeof podium)[number]): PresetRank => ({
      world: entry.world,
      value: entry.score,
      score: entry.score,
      text: entry.reasons[0]?.text ?? "odd in small ways only",
    });
    return { podium: podium.map(map), rest: rest.map(map), empty: worlds.length === 0 };
  }
  const preset = PRESETS[id];
  const ranked = worlds
    .map((world) => {
      const value = preset.value(world);
      return { world, value, score: value ?? 0, text: preset.describe(world, value) };
    })
    .sort((a, b) => {
      const aOk = meaningful(preset, a.value);
      const bOk = meaningful(preset, b.value);
      if (aOk !== bOk) return aOk ? -1 : 1;
      if (aOk && bOk && a.value !== b.value) return preset.better === "high" ? (b.value as number) - (a.value as number) : (a.value as number) - (b.value as number);
      return a.world.seed - b.world.seed;
    });
  const winners = ranked.filter((entry) => meaningful(preset, entry.value)).length;
  const cut = Math.min(PODIUM_SIZE, winners);
  return { podium: ranked.slice(0, cut), rest: ranked.slice(cut), empty: winners === 0 };
}
