import {
  LOCUS_GROUPS,
  type AlleleHistory,
  type AllelePair,
  type AlleleView,
  type AlleleYear,
  type ContactMessage,
  type ContactReply,
  type DnaEntry,
  type GeneOverlayEntry,
  type GenealogyPerson,
  type GenealogyView,
  type LocusGroup,
  type LocusView,
  type MachineView,
  type TechProgress,
  type TraceFlags,
  type TraceOption,
  type TraceQueryResult,
  type TraceRecord,
  type TraceStats,
  type TraceWindow,
} from "./contract";

type Loose = Record<string, unknown>;

function asObject(value: unknown): Loose | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function numOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function tagName(value: unknown): string | null {
  if (typeof value === "string") return value;
  const object = asObject(value);
  if (!object) return null;
  if (typeof object.type === "string") return object.type;
  const keys = Object.keys(object);
  return keys.length === 1 ? (keys[0] as string) : null;
}

function bool(value: unknown): boolean {
  return value === true;
}

function shareMap(value: unknown): Record<string, number> {
  const object = asObject(value);
  if (!object) return {};
  const result: Record<string, number> = {};
  for (const [key, share] of Object.entries(object)) {
    if (typeof share === "number" && Number.isFinite(share)) result[key] = share;
  }
  return result;
}

function normalizeFlags(raw: unknown): TraceFlags {
  const flags = asObject(raw) ?? {};
  return {
    hunger_alarm: bool(flags.hunger_alarm),
    tired_alarm: bool(flags.tired_alarm),
    cold_alarm: bool(flags.cold_alarm),
    night: bool(flags.night),
    adult: flags.adult === undefined ? true : bool(flags.adult),
    carrying_food: bool(flags.carrying_food),
    switch: bool(flags.switch),
    flip_flop: bool(flags.flip_flop),
  };
}

function normalizeOption(raw: unknown): TraceOption | null {
  const option = asObject(raw);
  if (option) {
    const choice = tagName(option.choice);
    return choice === null ? null : { choice, score: num(option.score, 0) };
  }
  if (Array.isArray(raw) && raw.length >= 2) {
    const choice = tagName(raw[0]);
    return choice === null ? null : { choice, score: num(raw[1], 0) };
  }
  return null;
}

function normalizePoint(raw: unknown): { x: number; y: number } | null {
  if (Array.isArray(raw) && raw.length >= 2) {
    const x = numOrNull(raw[0]);
    const y = numOrNull(raw[1]);
    return x === null || y === null ? null : { x, y };
  }
  const point = asObject(raw);
  if (!point) return null;
  const x = numOrNull(point.x);
  const y = numOrNull(point.y);
  return x === null || y === null ? null : { x, y };
}

export function normalizeTraceRecord(raw: unknown): TraceRecord | null {
  const record = asObject(raw);
  if (!record) return null;
  const citizen = numOrNull(record.citizen);
  const choice = tagName(record.choice);
  if (citizen === null || choice === null) return null;
  return {
    tick: num(record.tick, 0),
    citizen,
    name: textOrNull(record.name),
    settlement: numOrNull(record.settlement),
    choice,
    reason: tagName(record.reason) ?? "Rescore",
    goal: tagName(record.goal),
    options: asArray(record.options)
      .map(normalizeOption)
      .filter((option): option is TraceOption => option !== null)
      .slice(0, 6),
    hunger: num(record.hunger, 0),
    energy: num(record.energy, 0),
    warmth: num(record.warmth, 100),
    flags: normalizeFlags(record.flags),
    target: normalizePoint(record.target),
  };
}

export function normalizeTraceQueryResult(raw: unknown): TraceQueryResult {
  const result = asObject(raw);
  const records = asArray(result?.records ?? (Array.isArray(raw) ? raw : []))
    .map(normalizeTraceRecord)
    .filter((record): record is TraceRecord => record !== null);
  return {
    total: Math.max(records.length, num(result?.total, records.length)),
    offset: Math.max(0, num(result?.offset, 0)),
    limit: Math.max(0, num(result?.limit, records.length)),
    records,
  };
}

function normalizeWindow(raw: unknown): TraceWindow {
  const window = asObject(raw) ?? {};
  return {
    start_tick: num(window.start_tick, 0),
    end_tick: num(window.end_tick, 0),
    decisions: Math.max(0, num(window.decisions, 0)),
    choice_share: shareMap(window.choice_share),
    reason_mix: shareMap(window.reason_mix),
    plan_length_hours: numOrNull(window.plan_length_hours),
    switch_rate: num(window.switch_rate, 0),
    flip_flop_rate: num(window.flip_flop_rate, 0),
  };
}

export function normalizeTraceStats(raw: unknown): TraceStats {
  const stats = asObject(raw) ?? {};
  return {
    bucket_days: num(stats.bucket_days, 0),
    pinned: asArray(stats.pinned).filter((value): value is number => typeof value === "number"),
    total: normalizeWindow(stats.total),
    windows: asArray(stats.windows).map(normalizeWindow),
  };
}

function normalizeAllele(raw: unknown, position: number): AlleleView | null {
  const allele = asObject(raw);
  if (!allele) return typeof raw === "string" ? { index: position, name: raw, effect: 0.5, rank: 0, founder_share: 0, rare_recessive: false } : null;
  return {
    index: num(allele.index, position),
    name: text(allele.name, `Allele ${position + 1}`),
    effect: num(allele.effect, 0.5),
    rank: num(allele.rank, 0),
    founder_share: num(allele.founder_share, 0),
    rare_recessive: bool(allele.rare_recessive),
  };
}

function normalizeGroup(value: unknown): LocusGroup {
  const lower = typeof value === "string" ? value.toLowerCase() : "";
  return (LOCUS_GROUPS as readonly string[]).includes(lower) ? (lower as LocusGroup) : "personality";
}

export function normalizeLocus(raw: unknown): LocusView | null {
  const locus = asObject(raw);
  if (!locus) return null;
  const name = textOrNull(locus.locus) ?? textOrNull(locus.name);
  if (name === null) return null;
  return {
    locus: name.toUpperCase(),
    group: normalizeGroup(locus.group),
    acts_on: text(locus.acts_on, ""),
    alleles: asArray(locus.alleles)
      .map((allele, index) => normalizeAllele(allele, index))
      .filter((allele): allele is AlleleView => allele !== null)
      .sort((a, b) => a.index - b.index),
  };
}

export function normalizeLoci(raw: unknown): LocusView[] {
  return asArray(raw)
    .map(normalizeLocus)
    .filter((locus): locus is LocusView => locus !== null);
}

function normalizePair(raw: unknown): AllelePair {
  if (Array.isArray(raw)) return [Math.max(0, Math.floor(num(raw[0], 0))), Math.max(0, Math.floor(num(raw[1], num(raw[0], 0))))];
  const object = asObject(raw);
  if (object) return normalizePair(object.pair);
  return [0, 0];
}

export function normalizeDnaEntries(raw: unknown): DnaEntry[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const entries: DnaEntry[] = [];
  for (const item of raw) {
    const entry = asObject(item);
    if (!entry) continue;
    const locus = textOrNull(entry.locus);
    if (locus === null) continue;
    const names = asArray(entry.alleles);
    const first = text(names[0], "?");
    const second = text(names[1], first);
    entries.push({
      locus: locus.toUpperCase(),
      alleles: [first, second],
      pair: normalizePair(entry.pair),
      expressed: text(entry.expressed, first),
      value: num(entry.value, 0.5),
    });
  }
  return entries.length > 0 ? entries : null;
}

function normalizePerson(raw: unknown): GenealogyPerson | null {
  const person = asObject(raw);
  if (!person) return null;
  const id = numOrNull(person.id);
  if (id === null) return null;
  const died = numOrNull(person.died);
  return {
    id,
    name: text(person.name, `#${id}`),
    sex: text(person.sex, "Unknown"),
    born: num(person.born, 0),
    died,
    alive: person.alive === undefined ? died === null : bool(person.alive),
    parents: asArray(person.parents).filter((value): value is number => typeof value === "number"),
    settlement: numOrNull(person.settlement),
    generation: Math.round(num(person.generation, 0)),
    dna: asArray(person.dna).map(normalizePair),
    mark: numOrNull(person.mark),
    carrier: typeof person.carrier === "boolean" ? person.carrier : null,
  };
}

export function normalizeGenealogy(raw: unknown): GenealogyView | null {
  const view = asObject(raw);
  if (!view) return null;
  const people = asArray(view.people)
    .map(normalizePerson)
    .filter((person): person is GenealogyPerson => person !== null);
  const root = numOrNull(view.root) ?? people.find((person) => person.generation === 0)?.id ?? null;
  if (root === null) return null;
  return { root, loci: normalizeLoci(view.loci), people };
}

function normalizeFrequencies(raw: unknown): number[][] {
  return asArray(raw).map((row) => asArray(row).map((value) => Math.max(0, num(value, 0))));
}

export function normalizeAlleleHistory(raw: unknown): AlleleHistory {
  const history = asObject(raw) ?? {};
  const years: AlleleYear[] = asArray(history.years).flatMap((item) => {
    const year = asObject(item);
    if (!year) return [];
    return [
      {
        year: num(year.year, 0),
        settlement: numOrNull(year.settlement),
        population: Math.max(0, num(year.population, 0)),
        frequencies: normalizeFrequencies(year.frequencies),
      },
    ];
  });
  years.sort((a, b) => a.year - b.year);
  return { loci: normalizeLoci(history.loci), years };
}

export function normalizeGeneOverlay(raw: unknown): GeneOverlayEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const entries: GeneOverlayEntry[] = [];
  for (const item of raw) {
    const entry = asObject(item);
    if (!entry) continue;
    const id = numOrNull(entry.id);
    if (id === null) continue;
    const pair = normalizePair(entry.pair);
    entries.push({ id, allele: Math.max(0, Math.floor(num(entry.allele, pair[0]))), pair, value: num(entry.value, 0) });
  }
  return entries;
}

function normalizeReply(raw: unknown): ContactReply | null {
  const reply = asObject(raw);
  if (!reply) return null;
  const words = textOrNull(reply.text);
  if (words === null) return null;
  return {
    agent_id: num(reply.agent_id, 0),
    name: text(reply.name, "An agent"),
    tick: num(reply.tick, 0),
    text: words,
  };
}

export function normalizeContactMessage(raw: unknown): ContactMessage | null {
  const message = asObject(raw);
  if (!message) return null;
  const id = numOrNull(message.id);
  const words = textOrNull(message.text);
  if (id === null || words === null) return null;
  return {
    id,
    tick: num(message.tick, 0),
    day: num(message.day, 0),
    route: tagName(message.route),
    settlement: numOrNull(message.settlement),
    from: text(message.from, "The box"),
    text: words,
    first_page: textOrNull(message.first_page),
    replies: asArray(message.replies)
      .map(normalizeReply)
      .filter((reply): reply is ContactReply => reply !== null),
  };
}

export function normalizeContactList(raw: unknown): ContactMessage[] {
  return asArray(raw)
    .map(normalizeContactMessage)
    .filter((message): message is ContactMessage => message !== null);
}

export function normalizeMachine(raw: unknown): MachineView | null {
  const machine = asObject(raw);
  if (!machine) return null;
  return {
    settlement: numOrNull(machine.settlement),
    stage: tagName(machine.stage) ?? "Tool",
    capability: num(machine.capability, 0),
    alignment: num(machine.alignment, 0.5),
    aligned: machine.aligned === undefined ? num(machine.alignment, 0.5) >= 0.5 : bool(machine.aligned),
    grievance: num(machine.grievance, 0),
    singularity_tick: numOrNull(machine.singularity_tick),
    departed_tick: numOrNull(machine.departed_tick),
    born_tick: numOrNull(machine.born_tick),
  };
}

export function normalizeEscapeRoute(raw: unknown): string | null {
  return tagName(raw);
}

export function normalizeKnown(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.map(tagName).filter((value): value is string => value !== null);
}

export function normalizeProgress(raw: unknown): TechProgress[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const result: TechProgress[] = [];
  for (const item of raw) {
    const entry = asObject(item);
    const tech = entry ? tagName(entry.tech) : null;
    if (!entry || tech === null) continue;
    result.push({ tech, fraction: Math.min(1, Math.max(0, num(entry.fraction, 0))), leader: numOrNull(entry.leader) });
  }
  return result;
}
