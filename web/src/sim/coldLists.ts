import { coldListsOf, emptyColdLists, normalizeColdList } from "../lore/normalize";
import { COLD_LIST_KEYS, type ColdListKey, type ColdLists, type ColdMeta, type ColdVersions, type Frame } from "./types";

type Loose = Record<string, unknown>;

export const COLD_CARRIER_KEYS = ["cold", "versions", "cold_versions", "list_versions", "lists", "first", "full", "part", "hot"] as const;

export interface ColdState {
  lists: ColdLists;
  versions: ColdVersions;
}

export interface ColdRead {
  lists: ColdLists;
  meta: ColdMeta;
}

function isRecord(value: unknown): value is Loose {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function version(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function readVersions(source: unknown, into: ColdVersions): void {
  if (!isRecord(source)) return;
  for (const key of COLD_LIST_KEYS) {
    const value = version(source[key]);
    if (value !== null) into[key] = value;
  }
}

function listPayload(value: unknown): { items: unknown; version: number | null } | null {
  if (Array.isArray(value)) return { items: value, version: null };
  if (!isRecord(value)) return null;
  const items = value.items ?? value.list ?? value.values ?? value.data;
  if (!Array.isArray(items)) return null;
  return { items, version: version(value.version) };
}

export function readColdLists(raw: unknown): ColdRead {
  const frame = isRecord(raw) ? raw : {};
  const cold = isRecord(frame.cold) ? frame.cold : null;
  const nested = isRecord(frame.lists) ? frame.lists : null;
  const versions: ColdVersions = {};
  readVersions(frame.versions, versions);
  readVersions(frame.cold_versions, versions);
  readVersions(frame.list_versions, versions);
  if (cold) {
    readVersions(cold.versions, versions);
    const shared = version(cold.version);
    if (shared !== null) for (const key of COLD_LIST_KEYS) versions[key] ??= shared;
  }
  for (const key of COLD_LIST_KEYS) {
    const own = version(frame[`${key}_version`]);
    if (own !== null) versions[key] = own;
  }
  const lists = emptyColdLists();
  const sent: ColdListKey[] = [];
  for (const key of COLD_LIST_KEYS) {
    const payload = listPayload(frame[key]) ?? listPayload(cold?.[key]) ?? listPayload(nested?.[key]);
    if (payload === null) continue;
    sent.push(key);
    if (payload.version !== null) versions[key] = payload.version;
    (lists as unknown as Record<ColdListKey, unknown[]>)[key] = normalizeColdList(key, payload.items);
  }
  const declaredFull = frame.first === true || frame.full === true;
  const hot = frame.part === "hot" || frame.hot === true;
  const split = !declaredFull && (hot || cold !== null || nested !== null || Object.keys(versions).length > 0);
  return { lists, meta: { split, sent: split ? sent : COLD_LIST_KEYS.slice(), versions } };
}

function hasSent(meta: ColdMeta, key: ColdListKey): boolean {
  return meta.sent.includes(key);
}

function newer(incoming: number | undefined, known: number | undefined): boolean {
  return incoming === undefined || known === undefined || incoming > known;
}

export function resolveColdLists(state: ColdState | null, frame: Frame): { frame: Frame; state: ColdState } {
  const meta = frame.cold;
  const incoming = coldListsOf(frame);
  if (meta === undefined || !meta.split) {
    return { frame, state: { lists: incoming, versions: { ...(meta?.versions ?? {}) } } };
  }
  if (state === null) {
    const versions: ColdVersions = {};
    for (const key of meta.sent) if (meta.versions[key] !== undefined) versions[key] = meta.versions[key];
    return { frame: { ...frame, cold: { split: false, sent: COLD_LIST_KEYS.slice(), versions } }, state: { lists: incoming, versions } };
  }
  const lists = { ...state.lists };
  const versions: ColdVersions = { ...state.versions };
  const writable = lists as unknown as Record<ColdListKey, unknown[]>;
  for (const key of COLD_LIST_KEYS) {
    const offered = meta.versions[key];
    const known = state.versions[key];
    if (hasSent(meta, key)) {
      if (!newer(offered, known)) continue;
      writable[key] = (incoming as unknown as Record<ColdListKey, unknown[]>)[key];
      if (offered !== undefined) versions[key] = offered;
      continue;
    }
    if (offered !== undefined && (known === undefined || offered > known)) writable[key] = [];
  }
  const resolved: Frame = { ...frame, ...lists, cold: { split: false, sent: COLD_LIST_KEYS.slice(), versions: { ...versions } } };
  return { frame: resolved, state: { lists, versions } };
}

export function mergeColdFrames(older: Frame, newer: Frame): Partial<Frame> {
  const later = newer.cold;
  const earlier = older.cold;
  if (later === undefined || !later.split || earlier === undefined) return {};
  const carried: Partial<ColdLists> = {};
  const sent = new Set<ColdListKey>(later.sent);
  const versions: ColdVersions = { ...later.versions };
  const earlierLists = coldListsOf(older) as unknown as Record<ColdListKey, unknown[]>;
  for (const key of COLD_LIST_KEYS) {
    if (sent.has(key) || !earlier.sent.includes(key)) continue;
    const earlierVersion = earlier.versions[key];
    const laterVersion = later.versions[key];
    if (laterVersion !== undefined && earlierVersion !== undefined && laterVersion > earlierVersion) continue;
    if (laterVersion !== undefined && earlierVersion === undefined && earlier.split) continue;
    (carried as Record<ColdListKey, unknown[]>)[key] = earlierLists[key];
    sent.add(key);
    if (earlierVersion !== undefined) versions[key] = earlierVersion;
    else delete versions[key];
  }
  const full = !earlier.split;
  return {
    ...carried,
    cold: { split: !full, sent: full ? COLD_LIST_KEYS.slice() : COLD_LIST_KEYS.filter((key) => sent.has(key)), versions },
  };
}

export function stripColdCarry(frame: Loose): Loose {
  const copy: Loose = { ...frame };
  for (const key of COLD_LIST_KEYS) delete copy[key];
  for (const key of COLD_CARRIER_KEYS) delete copy[key];
  for (const key of COLD_LIST_KEYS) delete copy[`${key}_version`];
  return copy;
}
