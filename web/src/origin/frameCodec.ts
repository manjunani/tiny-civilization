import { normalizeOriginTail } from "./normalize";
import type { DecodedOriginFrame, OrganismColumns } from "./types";

export const FRAME_MAGIC = "TCOF";
export const FRAME_VERSION = 1;
export const HEADER_BYTES = 22;
export const RECORD_BYTES = 12;
export const TAIL_LENGTH_BYTES = 4;

const OFFSET_VERSION = 4;
const OFFSET_TICK = 6;
const OFFSET_COUNT = 14;
const OFFSET_SPECIES_ALIVE = 18;

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export class FrameDecodeError extends Error {
  override name = "FrameDecodeError";
}

export function emptyColumns(count: number): OrganismColumns {
  return {
    x: new Uint16Array(count),
    y: new Uint16Array(count),
    species: new Uint16Array(count),
    colony: new Uint16Array(count),
    size: new Uint8Array(count),
    hue: new Uint8Array(count),
    flags: new Uint8Array(count),
    energy: new Uint8Array(count),
  };
}

function hasMagic(bytes: Uint8Array): boolean {
  for (let index = 0; index < FRAME_MAGIC.length; index += 1) {
    if (bytes[index] !== FRAME_MAGIC.charCodeAt(index)) return false;
  }
  return true;
}

function readTick(view: DataView): number {
  const tick = view.getBigUint64(OFFSET_TICK, true);
  if (tick > BigInt(Number.MAX_SAFE_INTEGER)) throw new FrameDecodeError(`Origin frame tick ${tick} is out of range`);
  return Number(tick);
}

export function decodeOriginFrame(bytes: Uint8Array): DecodedOriginFrame {
  if (bytes.length < HEADER_BYTES) {
    throw new FrameDecodeError(`Origin frame is ${bytes.length} bytes, shorter than its ${HEADER_BYTES}-byte header`);
  }
  if (!hasMagic(bytes)) throw new FrameDecodeError("Origin frame does not start with TCOF");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(OFFSET_VERSION, true);
  const tick = readTick(view);
  const count = view.getUint32(OFFSET_COUNT, true);
  const speciesAlive = view.getUint32(OFFSET_SPECIES_ALIVE, true);
  const tailAt = HEADER_BYTES + count * RECORD_BYTES;
  if (bytes.length < tailAt + TAIL_LENGTH_BYTES) {
    throw new FrameDecodeError(`Origin frame says ${count} organisms but holds only ${bytes.length} bytes`);
  }
  const columns = emptyColumns(count);
  for (let index = 0, at = HEADER_BYTES; index < count; index += 1, at += RECORD_BYTES) {
    columns.x[index] = view.getUint16(at, true);
    columns.y[index] = view.getUint16(at + 2, true);
    columns.species[index] = view.getUint16(at + 4, true);
    columns.colony[index] = view.getUint16(at + 6, true);
    columns.size[index] = view.getUint8(at + 8);
    columns.hue[index] = view.getUint8(at + 9);
    columns.flags[index] = view.getUint8(at + 10);
    columns.energy[index] = view.getUint8(at + 11);
  }
  const tailLength = view.getUint32(tailAt, true);
  const textAt = tailAt + TAIL_LENGTH_BYTES;
  if (bytes.length < textAt + tailLength) {
    throw new FrameDecodeError(`Origin frame JSON tail claims ${tailLength} bytes but only ${bytes.length - textAt} remain`);
  }
  let parsed: unknown = {};
  if (tailLength > 0) {
    const text = decoder.decode(bytes.subarray(textAt, textAt + tailLength));
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new FrameDecodeError(`Origin frame JSON tail is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { version, tick, count, speciesAlive, ...columns, tail: normalizeOriginTail(parsed) };
}

export interface EncodableFrame extends OrganismColumns {
  version?: number;
  tick: number;
  count: number;
  speciesAlive: number;
  tailJson: unknown;
}

export function encodeOriginFrame(frame: EncodableFrame): Uint8Array {
  const tail = encoder.encode(JSON.stringify(frame.tailJson));
  const bytes = new Uint8Array(HEADER_BYTES + frame.count * RECORD_BYTES + TAIL_LENGTH_BYTES + tail.length);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < FRAME_MAGIC.length; index += 1) bytes[index] = FRAME_MAGIC.charCodeAt(index);
  view.setUint16(OFFSET_VERSION, frame.version ?? FRAME_VERSION, true);
  view.setBigUint64(OFFSET_TICK, BigInt(frame.tick), true);
  view.setUint32(OFFSET_COUNT, frame.count, true);
  view.setUint32(OFFSET_SPECIES_ALIVE, frame.speciesAlive, true);
  for (let index = 0, at = HEADER_BYTES; index < frame.count; index += 1, at += RECORD_BYTES) {
    view.setUint16(at, frame.x[index] ?? 0, true);
    view.setUint16(at + 2, frame.y[index] ?? 0, true);
    view.setUint16(at + 4, frame.species[index] ?? 0, true);
    view.setUint16(at + 6, frame.colony[index] ?? 0, true);
    view.setUint8(at + 8, frame.size[index] ?? 0);
    view.setUint8(at + 9, frame.hue[index] ?? 0);
    view.setUint8(at + 10, frame.flags[index] ?? 0);
    view.setUint8(at + 11, frame.energy[index] ?? 0);
  }
  const tailAt = HEADER_BYTES + frame.count * RECORD_BYTES;
  view.setUint32(tailAt, tail.length, true);
  bytes.set(tail, tailAt + TAIL_LENGTH_BYTES);
  return bytes;
}

export function columnBuffers(frame: OrganismColumns): ArrayBuffer[] {
  return [frame.x, frame.y, frame.species, frame.colony, frame.size, frame.hue, frame.flags, frame.energy].map(
    (column) => column.buffer as ArrayBuffer,
  );
}
