import { describe, expect, it } from "vitest";
import { FrameDecodeError, HEADER_BYTES, RECORD_BYTES, decodeOriginFrame, emptyColumns, encodeOriginFrame } from "./frameCodec";

function handBuiltFrame(): Uint8Array {
  const tail = new TextEncoder().encode(
    JSON.stringify({
      stats: { organisms: 2, species_alive: 2, species_total: 3, colonies: 1, biomass: 900, detritus: 40, max_generation: 7 },
      events: [{ tick: 300, kind: "OriginEvent", text: "A vent breathed out 20 new replicators" }],
      milestones: [{ kind: "Multicellular", tick: 280, species: 5, species_name: "Velum lentum" }],
      fields_dirty: true,
    }),
  );
  const bytes = [
    0x54, 0x43, 0x4f, 0x46,
    0x01, 0x00,
    0x2c, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x02, 0x00, 0x00, 0x00,
    0x02, 0x00, 0x00, 0x00,
    0x03, 0x01, 0x80, 0x00, 0x05, 0x00, 0x00, 0x00, 0x40, 0x9a, 0x01, 0xc8,
    0xff, 0x03, 0x7f, 0x01, 0x34, 0x12, 0x07, 0x00, 0xff, 0x00, 0x3c, 0x00,
    tail.length & 0xff, (tail.length >> 8) & 0xff, 0x00, 0x00,
  ];
  return Uint8Array.from([...bytes, ...tail]);
}

describe("decodeOriginFrame", () => {
  it("reads the D3 header and 12-byte records byte for byte", () => {
    const frame = decodeOriginFrame(handBuiltFrame());
    expect(frame.version).toBe(1);
    expect(frame.tick).toBe(300);
    expect(frame.count).toBe(2);
    expect(frame.speciesAlive).toBe(2);
    expect(Array.from(frame.x)).toEqual([259, 1023]);
    expect(Array.from(frame.y)).toEqual([128, 383]);
    expect(Array.from(frame.species)).toEqual([5, 0x1234]);
    expect(Array.from(frame.colony)).toEqual([0, 7]);
    expect(Array.from(frame.size)).toEqual([64, 255]);
    expect(Array.from(frame.hue)).toEqual([154, 0]);
    expect(Array.from(frame.flags)).toEqual([1, 60]);
    expect(Array.from(frame.energy)).toEqual([200, 0]);
  });

  it("parses the JSON tail into stats, events, milestones and the dirty flag", () => {
    const { tail } = decodeOriginFrame(handBuiltFrame());
    expect(tail.stats).toEqual({ organisms: 2, species_alive: 2, species_total: 3, colonies: 1, biomass: 900, detritus: 40, max_generation: 7 });
    expect(tail.events).toEqual([{ tick: 300, kind: "OriginEvent", text: "A vent breathed out 20 new replicators", species: null }]);
    expect(tail.milestones).toEqual([{ kind: "Multicellular", tick: 280, species: 5, speciesName: "Velum lentum", text: "" }]);
    expect(tail.fieldsDirty).toBe(true);
  });

  it("decodes a frame that sits at an odd offset inside a larger buffer", () => {
    const inner = handBuiltFrame();
    const outer = new Uint8Array(inner.length + 3);
    outer.set(inner, 3);
    expect(decodeOriginFrame(outer.subarray(3)).x[1]).toBe(1023);
  });

  it("reads a 64-bit tick above 2^32", () => {
    const bytes = handBuiltFrame();
    bytes[10] = 0x01;
    expect(decodeOriginFrame(bytes).tick).toBe(2 ** 32 + 300);
  });

  it("accepts an empty frame with an empty tail", () => {
    const bytes = new Uint8Array(HEADER_BYTES + 4);
    bytes.set([0x54, 0x43, 0x4f, 0x46, 1, 0]);
    const frame = decodeOriginFrame(bytes);
    expect(frame.count).toBe(0);
    expect(frame.tail.stats.organisms).toBe(0);
    expect(frame.tail.fieldsDirty).toBe(false);
  });

  it("rejects a wrong magic, a short header and truncated records or tails", () => {
    const good = handBuiltFrame();
    const badMagic = good.slice();
    badMagic[0] = 0x58;
    expect(() => decodeOriginFrame(badMagic)).toThrow(FrameDecodeError);
    expect(() => decodeOriginFrame(good.subarray(0, 10))).toThrow(/header/);
    expect(() => decodeOriginFrame(good.subarray(0, HEADER_BYTES + RECORD_BYTES))).toThrow(/organisms/);
    expect(() => decodeOriginFrame(good.subarray(0, good.length - 2))).toThrow(/tail/);
  });

  it("rejects a tail that is not JSON", () => {
    const bytes = new Uint8Array(HEADER_BYTES + 4 + 3);
    bytes.set([0x54, 0x43, 0x4f, 0x46, 1, 0]);
    bytes[HEADER_BYTES] = 3;
    bytes.set([0x7b, 0x7b, 0x7d], HEADER_BYTES + 4);
    expect(() => decodeOriginFrame(bytes)).toThrow(/not valid JSON/);
  });
});

describe("encodeOriginFrame", () => {
  it("writes exactly the bytes the decoder expects", () => {
    const columns = emptyColumns(2);
    columns.x.set([259, 1023]);
    columns.y.set([128, 383]);
    columns.species.set([5, 0x1234]);
    columns.colony.set([0, 7]);
    columns.size.set([64, 255]);
    columns.hue.set([154, 0]);
    columns.flags.set([1, 60]);
    columns.energy.set([200, 0]);
    const reference = handBuiltFrame();
    const tailAt = HEADER_BYTES + 2 * RECORD_BYTES;
    const tailJson = JSON.parse(new TextDecoder().decode(reference.subarray(tailAt + 4)));
    const encoded = encodeOriginFrame({ ...columns, tick: 300, count: 2, speciesAlive: 2, tailJson });
    expect(Array.from(encoded)).toEqual(Array.from(reference));
  });
});
