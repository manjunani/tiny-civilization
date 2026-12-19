import type { TerrainView } from "../../sim/types";
import { BODY_FIELDS, BODY_INDEX } from "../body";
import { encodeOriginFrame } from "../frameCodec";
import type { OriginSource } from "../source";
import {
  BODY_BLOCK_BYTES,
  ORGANISM_FLAGS,
  ORIGIN_DEFAULT_MAX_ORGANISMS,
  ORIGIN_DEFAULT_MUTATION_RATE,
  ORIGIN_LATTICE_X,
  ORIGIN_LATTICE_Y,
  ORIGIN_SUB,
  type FieldKind,
  type OriginConfig,
} from "../types";

const WATER = 0;
const SHALLOWS = 9;
const VENT_COUNT = 28;
const START_CELLS = 420;
const RESEED_BELOW = 200;
const RESEED_CELLS = 40;
const MAX_COLONY = 16;
const PRUNE_PEAK = 20;
const MAX_TREE_NODES = 4096;
const PREVIEW_MUTATION_BOOST = 0.15;
const TICKS_PER_PASS = 24;
const MAX_PASSES = 3;
const SEASON_TICKS = 24_000;

const SENSES = [
  "light is bright",
  "light is dim",
  "my energy is low",
  "my energy is high",
  "food is near",
  "a stranger is near",
  "kin are near",
  "the water is rich in chemicals",
  "I am on the shore",
  "signal A is loud",
  "my memory is set",
  "I am bonded",
  "I am old",
];

const ACTIONS = [
  "swim toward light",
  "swim away from strangers",
  "absorb light",
  "eat detritus",
  "bite the stranger",
  "divide",
  "bond with kin",
  "release my bonds",
  "share energy with kin",
  "emit signal A",
  "mate with a neighbour",
  "set my memory",
  "turn left",
  "rest",
];

const GENERA = ["Lux", "Velum", "Nox", "Spira", "Thalass", "Cyan", "Mira", "Proto", "Halo", "Nema", "Coral", "Fila", "Umbra", "Vitre", "Ostra", "Pela"];
const EPITHETS: Record<string, string> = {
  size: "magna",
  pigment: "picta",
  chemistry: "fervens",
  mouth: "vorax",
  flagellum: "natans",
  adhesion: "socia",
  armour: "loricata",
  spike: "spinosa",
  eye_range: "oculata",
  membrane: "terrestris",
  signal_colour: "lucens",
};

const DIRECTIONS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
];

function mix(seed: number, a: number, b: number, c: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (const value of [a, b, c]) {
    h = Math.imul(h ^ (value >>> 0), 0x85ebca6b) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
  }
  return h;
}

interface PreviewSpecies {
  id: number;
  parent: number | null;
  born: number;
  extinct: number | null;
  peak: number;
  population: number;
  genus: string;
  epithet: string;
  body: Uint8Array;
  rules: string[];
  newRule: number;
}

interface PreviewMilestone {
  kind: string;
  tick: number;
  species: number;
  species_name: string;
}

class PreviewOriginSource implements OriginSource {
  readonly preview = true;
  private seed = 0;
  private cap = ORIGIN_DEFAULT_MAX_ORGANISMS;
  private mutation = ORIGIN_DEFAULT_MUTATION_RATE;
  private tick = 0;
  private count = 0;
  private nextId = 1;
  private nextColony = 1;
  private terrainView: TerrainView | null = null;
  private water = new Uint8Array(0);
  private shallow = new Uint8Array(0);
  private baseLight = new Uint8Array(0);
  private chemistry = new Uint8Array(0);
  private detritus = new Uint8Array(0);
  private vents: number[] = [];
  private occupancy = new Int32Array(ORIGIN_LATTICE_X * ORIGIN_LATTICE_Y);
  private ids = new Uint32Array(0);
  private xs = new Uint16Array(0);
  private ys = new Uint16Array(0);
  private kinds = new Uint16Array(0);
  private colonies = new Uint16Array(0);
  private energies = new Int32Array(0);
  private ages = new Uint32Array(0);
  private generations = new Uint32Array(0);
  private flagBits = new Uint8Array(0);
  private colonySize = new Map<number, number>();
  private species: PreviewSpecies[] = [];
  private pendingEvents: { tick: number; kind: string; text: string; species: number | null }[] = [];
  private milestones: PreviewMilestone[] = [];
  private maxGeneration = 0;
  private lastFieldsTick = 0;

  constructor(private readonly terrainOf: (seed: number) => TerrainView) {}

  init(config: OriginConfig): void {
    this.seed = config.seed >>> 0;
    this.cap = Math.max(100, Math.min(ORIGIN_DEFAULT_MAX_ORGANISMS, Math.floor(config.max_organisms ?? ORIGIN_DEFAULT_MAX_ORGANISMS)));
    this.mutation = Math.max(0, Math.min(1, config.mutation_rate ?? ORIGIN_DEFAULT_MUTATION_RATE));
    const terrain = this.terrainOf(this.seed);
    this.terrainView = terrain;
    const tiles = terrain.width * terrain.height;
    this.water = new Uint8Array(tiles);
    this.shallow = new Uint8Array(tiles);
    this.baseLight = new Uint8Array(tiles);
    this.chemistry = new Uint8Array(tiles);
    this.detritus = new Uint8Array(tiles);
    for (let tile = 0; tile < tiles; tile += 1) {
      const kind = terrain.tiles[tile] ?? WATER;
      this.water[tile] = kind === WATER || kind === SHALLOWS ? 1 : 0;
      this.shallow[tile] = kind === SHALLOWS ? 1 : 0;
      const latitude = terrain.lat_top - (Math.floor(tile / terrain.width) + 0.5) * terrain.deg_per_tile;
      const sun = Math.max(0.08, Math.cos((latitude * Math.PI) / 180));
      this.baseLight[tile] = Math.round(255 * sun * (kind === SHALLOWS ? 1 : kind === WATER ? 0.7 : 1));
    }
    this.placeVents(terrain);
    this.tick = 0;
    this.count = 0;
    this.nextId = 1;
    this.nextColony = 1;
    this.maxGeneration = 0;
    this.colonySize.clear();
    this.species = [];
    this.pendingEvents = [];
    this.milestones = [];
    this.lastFieldsTick = 0;
    this.occupancy.fill(-1);
    this.ids = new Uint32Array(this.cap);
    this.xs = new Uint16Array(this.cap);
    this.ys = new Uint16Array(this.cap);
    this.kinds = new Uint16Array(this.cap);
    this.colonies = new Uint16Array(this.cap);
    this.energies = new Int32Array(this.cap);
    this.ages = new Uint32Array(this.cap);
    this.generations = new Uint32Array(this.cap);
    this.flagBits = new Uint8Array(this.cap);
    this.seedReplicators(START_CELLS, "The first replicators stir around the vents.");
  }

  private placeVents(terrain: TerrainView): void {
    this.vents = [];
    this.chemistry.fill(0);
    const deep: number[] = [];
    for (let tile = 0; tile < this.water.length; tile += 1) if (this.water[tile] && !this.shallow[tile]) deep.push(tile);
    for (let index = 0; index < VENT_COUNT && deep.length > 0; index += 1) {
      this.vents.push(deep[mix(this.seed, 71, index, 3) % deep.length] as number);
    }
    for (const vent of this.vents) {
      const vx = vent % terrain.width;
      const vy = Math.floor(vent / terrain.width);
      for (let dy = -6; dy <= 6; dy += 1) {
        for (let dx = -6; dx <= 6; dx += 1) {
          const x = (vx + dx + terrain.width) % terrain.width;
          const y = vy + dy;
          if (y < 0 || y >= terrain.height) continue;
          const tile = y * terrain.width + x;
          const strength = Math.round(240 * Math.exp(-(dx * dx + dy * dy) / 10));
          this.chemistry[tile] = Math.min(255, (this.chemistry[tile] ?? 0) + strength);
        }
      }
    }
  }

  private tileWidth(): number {
    return this.terrainView?.width ?? 256;
  }

  private tileOf(x: number, y: number): number {
    return Math.floor(y / ORIGIN_SUB) * this.tileWidth() + Math.floor(x / ORIGIN_SUB);
  }

  private livable(x: number, y: number, membrane: number): boolean {
    if (x < 0 || y < 0 || x >= ORIGIN_LATTICE_X || y >= ORIGIN_LATTICE_Y) return false;
    if (this.occupancy[y * ORIGIN_LATTICE_X + x] !== -1) return false;
    return this.water[this.tileOf(x, y)] === 1 || membrane > 170;
  }

  private nameFor(body: Uint8Array, id: number): { genus: string; epithet: string } {
    let best = BODY_INDEX.chemistry;
    for (let index = BODY_INDEX.chemistry; index < BODY_FIELDS.length; index += 1) if ((body[index] ?? 0) > (body[best] ?? 0)) best = index;
    const key = BODY_FIELDS[best]?.key ?? "size";
    return { genus: GENERA[mix(this.seed, id, 5, 9) % GENERA.length] as string, epithet: EPITHETS[key] ?? "prima" };
  }

  private ruleText(a: number, b: number, c: number): string {
    const first = SENSES[mix(this.seed, a, b, c) % SENSES.length] as string;
    const both = mix(this.seed, a, b, c + 1) % 3 === 0;
    const second = SENSES[mix(this.seed, a, b, c + 2) % SENSES.length] as string;
    const action = ACTIONS[mix(this.seed, a, b, c + 3) % ACTIONS.length] as string;
    const sense = both && second !== first ? `${first} and ${second}` : first;
    return `If ${sense}, ${action}`;
  }

  private addSpecies(parent: PreviewSpecies | null, body: Uint8Array, rules: string[], newRule: number): PreviewSpecies {
    const id = this.species.length + 1;
    const name = this.nameFor(body, id);
    const entry: PreviewSpecies = { id, parent: parent?.id ?? null, born: this.tick, extinct: null, peak: 0, population: 0, ...name, body, rules, newRule };
    this.species.push(entry);
    return entry;
  }

  private randomBody(salt: number): Uint8Array {
    const body = new Uint8Array(BODY_BLOCK_BYTES);
    for (let index = 0; index < 11; index += 1) body[index] = mix(this.seed, salt, index, 17) % 96;
    body[BODY_INDEX.pigment] = mix(this.seed, salt, 1, 29) % 256;
    body[BODY_INDEX.flagellum] = 40 + (mix(this.seed, salt, 4, 31) % 80);
    return body;
  }

  private seedReplicators(cells: number, text: string): void {
    const salt = this.species.length + this.tick;
    const rules = Array.from({ length: 4 }, (_, index) => this.ruleText(salt, index, 0));
    const founder = this.addSpecies(null, this.randomBody(salt), rules, -1);
    let placed = 0;
    for (let attempt = 0; attempt < cells * 8 && placed < cells && this.count < this.cap; attempt += 1) {
      const vent = this.vents[mix(this.seed, salt, attempt, 1) % Math.max(1, this.vents.length)] ?? 0;
      const vx = (vent % this.tileWidth()) * ORIGIN_SUB + (mix(this.seed, salt, attempt, 2) % 24) - 12;
      const vy = Math.floor(vent / this.tileWidth()) * ORIGIN_SUB + (mix(this.seed, salt, attempt, 3) % 24) - 12;
      if (!this.livable(vx, vy, 0)) continue;
      this.spawn(vx, vy, founder.id, 0, 80, 0);
      placed += 1;
    }
    this.pendingEvents.push({ tick: this.tick, kind: "OriginEvent", text: `${text} ${placed} minimal replicators appear.`, species: founder.id });
  }

  private spawn(x: number, y: number, species: number, colony: number, energy: number, generation: number): number {
    const index = this.count;
    this.count += 1;
    this.ids[index] = this.nextId++;
    this.xs[index] = x;
    this.ys[index] = y;
    this.kinds[index] = species;
    this.colonies[index] = colony;
    this.energies[index] = energy;
    this.ages[index] = 0;
    this.generations[index] = generation;
    this.flagBits[index] = 0;
    this.occupancy[y * ORIGIN_LATTICE_X + x] = index;
    if (colony !== 0) this.colonySize.set(colony, (this.colonySize.get(colony) ?? 0) + 1);
    this.maxGeneration = Math.max(this.maxGeneration, generation);
    return index;
  }

  private mutate(parent: PreviewSpecies, salt: number): PreviewSpecies {
    const body = parent.body.slice();
    for (let nudge = 0; nudge < 3; nudge += 1) {
      const field = mix(this.seed, salt, nudge, 41) % 11;
      const delta = (mix(this.seed, salt, nudge, 43) % 97) - 40;
      body[field] = Math.max(0, Math.min(255, (body[field] ?? 0) + delta));
    }
    const rules = parent.rules.slice();
    const choice = mix(this.seed, salt, 7, 47) % 4;
    let newRule = mix(this.seed, salt, 8, 53) % Math.max(1, rules.length);
    const fresh = this.ruleText(salt, this.tick, 61);
    if (choice === 0 && rules.length < 24) {
      rules.splice(newRule, 0, fresh);
    } else if (choice === 1 && rules.length > 2) {
      rules.splice(newRule, 1);
      newRule = -1;
    } else {
      rules[newRule] = fresh;
    }
    return this.addSpecies(parent, body, rules, newRule);
  }

  step(ticks: number): void {
    const total = Math.max(1, Math.floor(ticks));
    const passes = Math.min(MAX_PASSES, Math.max(1, Math.ceil(total / TICKS_PER_PASS)));
    const dt = total / passes;
    for (let pass = 0; pass < passes; pass += 1) {
      this.tick += Math.round(dt);
      this.pass(dt);
    }
    if (this.count < RESEED_BELOW) this.seedReplicators(RESEED_CELLS, "Life is scarce; a vent breathes out new chemistry.");
    this.census();
  }

  private pass(dt: number): void {
    const season = Math.sin((this.tick / SEASON_TICKS) * Math.PI * 2);
    const scale = dt / TICKS_PER_PASS;
    for (let index = this.count - 1; index >= 0; index -= 1) {
      if ((this.energies[index] ?? 0) <= -1000) continue;
      const sp = this.species[(this.kinds[index] ?? 1) - 1] as PreviewSpecies;
      const body = sp.body;
      const x = this.xs[index] ?? 0;
      const y = this.ys[index] ?? 0;
      const tile = this.tileOf(x, y);
      const salt = mix(this.seed, this.ids[index] ?? 0, this.tick, 0);
      const chem = body[BODY_INDEX.chemistry] ?? 0;
      const mouth = body[BODY_INDEX.mouth] ?? 0;
      const spike = body[BODY_INDEX.spike] ?? 0;
      const size = body[BODY_INDEX.size] ?? 0;
      const photo = chem < 120 && mouth < 140;
      const light = (this.baseLight[tile] ?? 0) * (0.85 + 0.15 * season);
      let gain = photo ? light / 26 : 0;
      gain += (chem / 255) * ((this.chemistry[tile] ?? 0) / 12);
      if (mouth >= 96 && (this.detritus[tile] ?? 0) > 0) {
        gain += 6;
        this.detritus[tile] = (this.detritus[tile] ?? 0) - 1;
      }
      let flags = photo ? ORGANISM_FLAGS.photosynthesiser : 0;
      if (this.water[tile] === 0) flags |= ORGANISM_FLAGS.land;
      if (spike > 150 && mouth > 96) {
        flags |= ORGANISM_FLAGS.predator;
        gain += this.bite(index, salt, size);
      }
      const upkeep = 3 + size / 60 + spike / 160 + (body[BODY_INDEX.armour] ?? 0) / 200 + sp.rules.length / 8 + (this.water[tile] === 0 ? (255 - (body[BODY_INDEX.membrane] ?? 0)) / 40 : 0);
      this.energies[index] = Math.min(400, (this.energies[index] ?? 0) + Math.round((gain - upkeep) * scale));
      this.ages[index] = (this.ages[index] ?? 0) + Math.round(dt);
      this.move(index, salt, body);
      if ((body[BODY_INDEX.signalColour] ?? 0) >= 128 && salt % 5 === 0) flags |= ORGANISM_FLAGS.signalling;
      if (sp.rules.some((rule) => rule.includes("mate")) && salt % 7 === 0) flags |= ORGANISM_FLAGS.mating;
      if ((this.colonies[index] ?? 0) !== 0) flags |= ORGANISM_FLAGS.bonded;
      this.flagBits[index] = flags;
      const threshold = 90 + size / 2;
      if ((this.energies[index] ?? 0) > threshold) this.divide(index, sp, salt);
      const lifespan = 600 + size * 6;
      if ((this.energies[index] ?? 0) <= 0 || (this.ages[index] ?? 0) > lifespan) this.energies[index] = -1000;
    }
    this.compact();
  }

  private bite(index: number, salt: number, size: number): number {
    const [dx, dy] = DIRECTIONS[salt % DIRECTIONS.length] as [number, number];
    const nx = (this.xs[index] ?? 0) + dx;
    const ny = (this.ys[index] ?? 0) + dy;
    if (nx < 0 || ny < 0 || nx >= ORIGIN_LATTICE_X || ny >= ORIGIN_LATTICE_Y) return 0;
    const victim = this.occupancy[ny * ORIGIN_LATTICE_X + nx] ?? -1;
    if (victim < 0 || victim === index || this.kinds[victim] === this.kinds[index]) return 0;
    const victimSpecies = this.species[(this.kinds[victim] ?? 1) - 1] as PreviewSpecies;
    if ((victimSpecies.body[BODY_INDEX.size] ?? 0) + (victimSpecies.body[BODY_INDEX.armour] ?? 0) > size + 40) return 0;
    if ((this.energies[victim] ?? 0) <= -1000) return 0;
    const meal = Math.max(0, this.energies[victim] ?? 0);
    this.energies[victim] = -1000;
    return meal / 2;
  }

  private move(index: number, salt: number, body: Uint8Array): void {
    const flagellum = body[BODY_INDEX.flagellum] ?? 0;
    if (salt % 256 >= flagellum) return;
    const x = this.xs[index] ?? 0;
    const y = this.ys[index] ?? 0;
    const [ax, ay] = DIRECTIONS[(salt >>> 8) % DIRECTIONS.length] as [number, number];
    const [bx, by] = DIRECTIONS[(salt >>> 12) % DIRECTIONS.length] as [number, number];
    const membrane = body[BODY_INDEX.membrane] ?? 0;
    const lightA = this.baseLight[this.tileOf(Math.max(0, x + ax * 4), Math.max(0, y + ay * 4))] ?? 0;
    const lightB = this.baseLight[this.tileOf(Math.max(0, x + bx * 4), Math.max(0, y + by * 4))] ?? 0;
    const [dx, dy] = lightA >= lightB ? [ax, ay] : [bx, by];
    const nx = (x + dx + ORIGIN_LATTICE_X) % ORIGIN_LATTICE_X;
    const ny = y + dy;
    if ((this.colonies[index] ?? 0) !== 0 && salt % 3 !== 0) return;
    if (!this.livable(nx, ny, membrane)) return;
    this.occupancy[y * ORIGIN_LATTICE_X + x] = -1;
    this.occupancy[ny * ORIGIN_LATTICE_X + nx] = index;
    this.xs[index] = nx;
    this.ys[index] = ny;
  }

  private divide(index: number, sp: PreviewSpecies, salt: number): void {
    if (this.count >= this.cap) return;
    const x = this.xs[index] ?? 0;
    const y = this.ys[index] ?? 0;
    const membrane = sp.body[BODY_INDEX.membrane] ?? 0;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const [dx, dy] = DIRECTIONS[(salt + attempt * 3) % DIRECTIONS.length] as [number, number];
      const nx = (x + dx + ORIGIN_LATTICE_X) % ORIGIN_LATTICE_X;
      const ny = y + dy;
      if (!this.livable(nx, ny, membrane)) continue;
      const half = Math.floor((this.energies[index] ?? 0) / 2);
      this.energies[index] = half;
      const mutates = mix(this.seed, salt, attempt, 97) % 10_000 < this.mutation * PREVIEW_MUTATION_BOOST * 10_000;
      const childSpecies = mutates ? this.mutate(sp, salt).id : sp.id;
      let colony = 0;
      if ((sp.body[BODY_INDEX.adhesion] ?? 0) > 120 && !mutates) {
        colony = this.colonies[index] ?? 0;
        if (colony === 0) {
          colony = this.nextColony;
          this.nextColony = (this.nextColony % 65_534) + 1;
          this.colonies[index] = colony;
          this.colonySize.set(colony, 1);
        }
        if ((this.colonySize.get(colony) ?? 0) >= MAX_COLONY) colony = 0;
      }
      this.spawn(nx, ny, childSpecies, colony, half, (this.generations[index] ?? 0) + 1);
      return;
    }
  }

  private compact(): void {
    let write = 0;
    for (let read = 0; read < this.count; read += 1) {
      const x = this.xs[read] ?? 0;
      const y = this.ys[read] ?? 0;
      if ((this.energies[read] ?? 0) <= -1000) {
        this.occupancy[y * ORIGIN_LATTICE_X + x] = -1;
        const tile = this.tileOf(x, y);
        this.detritus[tile] = Math.min(255, (this.detritus[tile] ?? 0) + 3);
        const colony = this.colonies[read] ?? 0;
        if (colony !== 0) {
          const left = (this.colonySize.get(colony) ?? 1) - 1;
          if (left <= 0) this.colonySize.delete(colony);
          else this.colonySize.set(colony, left);
        }
        continue;
      }
      if (write !== read) {
        this.ids[write] = this.ids[read] ?? 0;
        this.xs[write] = x;
        this.ys[write] = y;
        this.kinds[write] = this.kinds[read] ?? 1;
        this.colonies[write] = this.colonies[read] ?? 0;
        this.energies[write] = this.energies[read] ?? 0;
        this.ages[write] = this.ages[read] ?? 0;
        this.generations[write] = this.generations[read] ?? 0;
        this.flagBits[write] = this.flagBits[read] ?? 0;
        this.occupancy[y * ORIGIN_LATTICE_X + x] = write;
      }
      write += 1;
    }
    this.count = write;
  }

  private census(): void {
    for (const sp of this.species) sp.population = 0;
    let predators = 0;
    let onLand = 0;
    let signalling = 0;
    let mating = 0;
    for (let index = 0; index < this.count; index += 1) {
      const sp = this.species[(this.kinds[index] ?? 1) - 1];
      if (sp) sp.population += 1;
      const flags = this.flagBits[index] ?? 0;
      if (flags & ORGANISM_FLAGS.predator) predators += 1;
      if (flags & ORGANISM_FLAGS.land) onLand += 1;
      if (flags & ORGANISM_FLAGS.signalling) signalling += 1;
      if (flags & ORGANISM_FLAGS.mating) mating += 1;
    }
    let alive = 0;
    for (const sp of this.species) {
      sp.peak = Math.max(sp.peak, sp.population);
      if (sp.population > 0) alive += 1;
      if (sp.population === 0 && sp.extinct === null) sp.extinct = this.tick;
    }
    const bigColonies = Array.from(this.colonySize.values()).filter((size) => size >= 4).length;
    this.detect("Multicellular", bigColonies >= 20, ORGANISM_FLAGS.bonded);
    this.detect("Predation", predators >= 30, ORGANISM_FLAGS.predator);
    this.detect("Land", onLand >= 50, ORGANISM_FLAGS.land);
    this.detect("Signalling", signalling >= 60, ORGANISM_FLAGS.signalling);
    this.detect("Sex", mating >= 80, ORGANISM_FLAGS.mating);
    this.detect("SocialGroups", alive >= 25 && bigColonies >= 30, ORGANISM_FLAGS.bonded);
    this.detect("Differentiation", bigColonies >= 40 && this.maxGeneration >= 200, ORGANISM_FLAGS.bonded);
  }

  private detect(kind: string, condition: boolean, flag: number): void {
    if (!condition || this.milestones.some((entry) => entry.kind === kind)) return;
    let credited: PreviewSpecies | null = null;
    for (let index = 0; index < this.count; index += 1) {
      if (((this.flagBits[index] ?? 0) & flag) === 0) continue;
      credited = this.species[(this.kinds[index] ?? 1) - 1] ?? null;
      break;
    }
    if (!credited) return;
    const speciesName = `${credited.genus} ${credited.epithet}`;
    this.milestones.push({ kind, tick: this.tick, species: credited.id, species_name: speciesName });
    this.pendingEvents.push({ tick: this.tick, kind: "Milestone", text: `${kind} detected in ${speciesName}.`, species: credited.id });
  }

  terrain(): TerrainView {
    if (!this.terrainView) throw new Error("The preview world has not started.");
    return this.terrainView;
  }

  frame(): Uint8Array {
    const count = this.count;
    const hue = new Uint8Array(count);
    const size = new Uint8Array(count);
    const energy = new Uint8Array(count);
    for (let index = 0; index < count; index += 1) {
      const sp = this.species[(this.kinds[index] ?? 1) - 1] as PreviewSpecies;
      hue[index] = ((sp.body[BODY_INDEX.pigment] ?? 0) + ((this.ids[index] ?? 0) % 9) - 4) & 0xff;
      size[index] = sp.body[BODY_INDEX.size] ?? 0;
      energy[index] = Math.max(0, Math.min(255, this.energies[index] ?? 0));
    }
    const alive = this.species.filter((sp) => sp.population > 0).length;
    const biomass = Array.from(this.energies.subarray(0, count)).reduce((sum, value) => sum + Math.max(0, value), 0);
    const detritus = this.detritus.reduce((sum, value) => sum + value, 0);
    const fieldsDirty = this.tick - this.lastFieldsTick >= 600;
    if (fieldsDirty) this.lastFieldsTick = this.tick;
    const tailJson = {
      stats: {
        organisms: count,
        species_alive: alive,
        species_total: this.species.length,
        colonies: this.colonySize.size,
        biomass,
        detritus,
        max_generation: this.maxGeneration,
      },
      events: this.pendingEvents,
      milestones: this.milestones,
      fields_dirty: fieldsDirty,
    };
    this.pendingEvents = [];
    return encodeOriginFrame({
      tick: this.tick,
      count,
      speciesAlive: alive,
      x: this.xs.subarray(0, count),
      y: this.ys.subarray(0, count),
      species: this.kinds.subarray(0, count),
      colony: this.colonies.subarray(0, count),
      size,
      hue,
      flags: this.flagBits.subarray(0, count),
      energy,
      tailJson,
    });
  }

  inspect(x: number, y: number): unknown {
    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < this.count; index += 1) {
      const distance = ((this.xs[index] ?? 0) - x) ** 2 + ((this.ys[index] ?? 0) - y) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    if (best < 0) return null;
    const sp = this.species[(this.kinds[best] ?? 1) - 1] as PreviewSpecies;
    const id = this.ids[best] ?? 0;
    const age = this.ages[best] ?? 0;
    const body: Record<string, number> = {};
    BODY_FIELDS.forEach((field, index) => {
      body[field.key] = sp.body[index] ?? 0;
    });
    const colony = this.colonies[best] ?? 0;
    const members: number[] = [];
    if (colony !== 0) for (let index = 0; index < this.count; index += 1) if (this.colonies[index] === colony) members.push(this.ids[index] ?? 0);
    return {
      id,
      species: sp.id,
      species_name: `${sp.genus} ${sp.epithet}`,
      generation: this.generations[best] ?? 0,
      energy: this.energies[best] ?? 0,
      age,
      body,
      rules: sp.rules.map((text, index) => ({
        text,
        fired_count: mix(this.seed, id, index, 5) % 4 === 0 ? 0 : Math.floor(age / (2 + index)) + (mix(this.seed, id, index, 6) % 5),
        new_in_this_generation: index === sp.newRule,
      })),
      parent_species: sp.parent,
      colony_members: members,
      x: this.xs[best] ?? 0,
      y: this.ys[best] ?? 0,
    };
  }

  tree(): unknown {
    const keep = new Set<number>();
    for (const sp of this.species) if (sp.extinct === null || sp.peak >= PRUNE_PEAK) keep.add(sp.id);
    for (const id of Array.from(keep)) {
      let parent = this.species[id - 1]?.parent ?? null;
      while (parent !== null && !keep.has(parent)) {
        keep.add(parent);
        parent = this.species[parent - 1]?.parent ?? null;
      }
    }
    const nodes = this.species
      .filter((sp) => keep.has(sp.id))
      .slice(-MAX_TREE_NODES)
      .map((sp) => ({
        id: sp.id,
        parent: sp.parent,
        born: sp.born,
        extinct: sp.extinct,
        peak: sp.peak,
        population: sp.population,
        name: `${sp.genus} ${sp.epithet}`,
        epithet: sp.epithet,
        type_genome: { body: Array.from(sp.body), rules: sp.rules },
      }));
    return { nodes };
  }

  fields(kind: FieldKind): Uint8Array {
    if (kind === "chemistry") return this.chemistry.slice();
    if (kind === "detritus") return this.detritus.slice();
    const season = Math.sin((this.tick / SEASON_TICKS) * Math.PI * 2);
    return this.baseLight.map((value) => Math.max(0, Math.min(255, Math.round(value * (0.85 + 0.15 * season)))));
  }
}

export function createPreviewOriginSource(terrainOf: (seed: number) => TerrainView): OriginSource {
  return new PreviewOriginSource(terrainOf);
}
