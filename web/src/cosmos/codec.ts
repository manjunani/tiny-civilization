import {
  COSMOS_FRAME_HEADER_BYTES,
  COSMOS_FRAME_MAGIC,
  COSMOS_FRAME_VERSION,
  COSMOS_STAR_STATE_BYTES,
  COSMOS_TAIL_LENGTH_BYTES,
  LAST_HEARD_NEVER,
  STAR_RECORD_BYTES,
  type CosmosFrameView,
  type StarTable,
} from "./contract";
import { normalizeFrameTail } from "./normalize";

const OFFSET_VERSION = 4;
const OFFSET_TURN = 6;
const OFFSET_COUNT = 14;

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export class CosmosDecodeError extends Error {
  override name = "CosmosDecodeError";
}

export function emptyStarTable(count: number): StarTable {
  return {
    count,
    x: new Int16Array(count),
    y: new Int16Array(count),
    starClass: new Uint8Array(count),
    flags: new Uint8Array(count),
    sector: new Uint16Array(count),
  };
}

export function decodeStars(bytes: Uint8Array): StarTable {
  if (bytes.length % STAR_RECORD_BYTES !== 0) {
    throw new CosmosDecodeError(`Star table is ${bytes.length} bytes, not a multiple of ${STAR_RECORD_BYTES}`);
  }
  const count = bytes.length / STAR_RECORD_BYTES;
  const table = emptyStarTable(count);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let index = 0, at = 0; index < count; index += 1, at += STAR_RECORD_BYTES) {
    table.x[index] = view.getInt16(at, true);
    table.y[index] = view.getInt16(at + 2, true);
    table.starClass[index] = view.getUint8(at + 4);
    table.flags[index] = view.getUint8(at + 5);
    table.sector[index] = view.getUint16(at + 6, true);
  }
  return table;
}

export function encodeStars(table: StarTable): Uint8Array {
  const bytes = new Uint8Array(table.count * STAR_RECORD_BYTES);
  const view = new DataView(bytes.buffer);
  for (let index = 0, at = 0; index < table.count; index += 1, at += STAR_RECORD_BYTES) {
    view.setInt16(at, table.x[index] ?? 0, true);
    view.setInt16(at + 2, table.y[index] ?? 0, true);
    view.setUint8(at + 4, table.starClass[index] ?? 0);
    view.setUint8(at + 5, table.flags[index] ?? 0);
    view.setUint16(at + 6, table.sector[index] ?? 0, true);
  }
  return bytes;
}

function hasMagic(bytes: Uint8Array): boolean {
  for (let index = 0; index < COSMOS_FRAME_MAGIC.length; index += 1) {
    if (bytes[index] !== COSMOS_FRAME_MAGIC.charCodeAt(index)) return false;
  }
  return true;
}

export function decodeCosmosFrame(bytes: Uint8Array): CosmosFrameView {
  if (bytes.length < COSMOS_FRAME_HEADER_BYTES) {
    throw new CosmosDecodeError(`Cosmos frame is ${bytes.length} bytes, shorter than its ${COSMOS_FRAME_HEADER_BYTES}-byte header`);
  }
  if (!hasMagic(bytes)) throw new CosmosDecodeError(`Cosmos frame does not start with ${COSMOS_FRAME_MAGIC}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(OFFSET_VERSION, true);
  const rawTurn = view.getBigUint64(OFFSET_TURN, true);
  if (rawTurn > BigInt(Number.MAX_SAFE_INTEGER)) throw new CosmosDecodeError(`Cosmos frame turn ${rawTurn} is out of range`);
  const count = view.getUint32(OFFSET_COUNT, true);
  const tailAt = COSMOS_FRAME_HEADER_BYTES + count * COSMOS_STAR_STATE_BYTES;
  if (bytes.length < tailAt + COSMOS_TAIL_LENGTH_BYTES) {
    throw new CosmosDecodeError(`Cosmos frame says ${count} stars but holds only ${bytes.length} bytes`);
  }
  const owner = new Uint8Array(count);
  const development = new Uint8Array(count);
  const flags = new Uint8Array(count);
  const lastHeard = new Uint8Array(count);
  for (let index = 0, at = COSMOS_FRAME_HEADER_BYTES; index < count; index += 1, at += COSMOS_STAR_STATE_BYTES) {
    owner[index] = bytes[at] ?? 0;
    development[index] = bytes[at + 1] ?? 0;
    flags[index] = bytes[at + 2] ?? 0;
    lastHeard[index] = bytes[at + 3] ?? LAST_HEARD_NEVER;
  }
  const tailLength = view.getUint32(tailAt, true);
  const textAt = tailAt + COSMOS_TAIL_LENGTH_BYTES;
  if (bytes.length < textAt + tailLength) {
    throw new CosmosDecodeError(`Cosmos frame JSON tail claims ${tailLength} bytes but only ${bytes.length - textAt} remain`);
  }
  let parsed: unknown = {};
  if (tailLength > 0) {
    try {
      parsed = JSON.parse(decoder.decode(bytes.subarray(textAt, textAt + tailLength)));
    } catch (error) {
      throw new CosmosDecodeError(`Cosmos frame JSON tail is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { version, turn: Number(rawTurn), count, owner, development, flags, lastHeard, tail: normalizeFrameTail(parsed) };
}

export interface EncodableCosmosFrame {
  version?: number;
  turn: number;
  count: number;
  owner: ArrayLike<number>;
  development: ArrayLike<number>;
  flags: ArrayLike<number>;
  lastHeard: ArrayLike<number>;
  tailJson: unknown;
}

export function encodeCosmosFrame(frame: EncodableCosmosFrame): Uint8Array {
  const tail = encoder.encode(JSON.stringify(frame.tailJson));
  const tailAt = COSMOS_FRAME_HEADER_BYTES + frame.count * COSMOS_STAR_STATE_BYTES;
  const bytes = new Uint8Array(tailAt + COSMOS_TAIL_LENGTH_BYTES + tail.length);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < COSMOS_FRAME_MAGIC.length; index += 1) bytes[index] = COSMOS_FRAME_MAGIC.charCodeAt(index);
  view.setUint16(OFFSET_VERSION, frame.version ?? COSMOS_FRAME_VERSION, true);
  view.setBigUint64(OFFSET_TURN, BigInt(frame.turn), true);
  view.setUint32(OFFSET_COUNT, frame.count, true);
  for (let index = 0, at = COSMOS_FRAME_HEADER_BYTES; index < frame.count; index += 1, at += COSMOS_STAR_STATE_BYTES) {
    bytes[at] = frame.owner[index] ?? 0;
    bytes[at + 1] = frame.development[index] ?? 0;
    bytes[at + 2] = frame.flags[index] ?? 0;
    bytes[at + 3] = frame.lastHeard[index] ?? LAST_HEARD_NEVER;
  }
  view.setUint32(tailAt, tail.length, true);
  bytes.set(tail, tailAt + COSMOS_TAIL_LENGTH_BYTES);
  return bytes;
}

export function lastHeardBucket(ageTurns: number): number {
  if (!Number.isFinite(ageTurns) || ageTurns < 0) return LAST_HEARD_NEVER;
  const age = Math.floor(ageTurns);
  if (age === 0) return 0;
  return Math.min(LAST_HEARD_NEVER - 1, Math.floor(Math.log2(age)) + 1);
}

export interface AgeRange {
  minTurns: number;
  maxTurns: number;
}

export function lastHeardTurns(bucket: number): AgeRange | null {
  if (bucket === LAST_HEARD_NEVER || !Number.isInteger(bucket) || bucket < 0) return null;
  if (bucket === 0) return { minTurns: 0, maxTurns: 0 };
  return { minTurns: 2 ** (bucket - 1), maxTurns: 2 ** bucket - 1 };
}

export function starTableBuffers(table: StarTable): ArrayBuffer[] {
  return [table.x, table.y, table.starClass, table.flags, table.sector].map((column) => column.buffer as ArrayBuffer);
}

export function cosmosFrameBuffers(frame: CosmosFrameView): ArrayBuffer[] {
  return [frame.owner, frame.development, frame.flags, frame.lastHeard].map((column) => column.buffer as ArrayBuffer);
}
