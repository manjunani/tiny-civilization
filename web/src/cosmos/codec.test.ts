import { describe, expect, it } from "vitest";
import {
  CosmosDecodeError,
  decodeCosmosFrame,
  decodeStars,
  emptyStarTable,
  encodeCosmosFrame,
  encodeStars,
  lastHeardBucket,
  lastHeardTurns,
} from "./codec";
import { COSMOS_FRAME_HEADER_BYTES, LAST_HEARD_NEVER, STAR_RECORD_BYTES } from "./contract";
import { fixtureGalaxyFrame, fixtureGalaxyFrameBytes, fixtureStarBytes, fixtureStars } from "./fixtures";

describe("star table codec", () => {
  it("round-trips signed coordinates, class, flags and sector", () => {
    const table = emptyStarTable(3);
    table.x.set([-12500, 0, 32767]);
    table.y.set([7, -32768, -1]);
    table.starClass.set([4, 6, 7]);
    table.flags.set([1 | 2 | 8, 4, 0]);
    table.sector.set([256 + 40, 255 * 256 + 3, 65535]);
    const bytes = encodeStars(table);
    expect(bytes.length).toBe(3 * STAR_RECORD_BYTES);
    expect(decodeStars(bytes)).toEqual(table);
  });

  it("reads little-endian fields at the documented offsets", () => {
    const bytes = new Uint8Array([0xfe, 0xff, 0x10, 0x00, 5, 9, 0x34, 0x12]);
    const table = decodeStars(bytes);
    expect(table.x[0]).toBe(-2);
    expect(table.y[0]).toBe(16);
    expect(table.starClass[0]).toBe(5);
    expect(table.flags[0]).toBe(9);
    expect(table.sector[0]).toBe(0x1234);
  });

  it("rejects a length that is not a whole number of records", () => {
    expect(() => decodeStars(new Uint8Array(9))).toThrow(CosmosDecodeError);
  });

  it("decodes the 2,048-star fixture with the home star first", () => {
    const stars = fixtureStars();
    expect(stars.count).toBe(2048);
    expect(fixtureStarBytes().length).toBe(2048 * 8);
    expect(stars.flags[0] ?? 0).toBe(1 | 2 | 8);
    expect(stars.starClass[0]).toBe(4);
  });
});

describe("TCCF cosmos frame codec", () => {
  const tail = {
    signals: [{ star: 1, born_turn: 400, speed_milli_c: 1000 }],
    pulses: [{ from: 0, to: 1, sent_turn: 410, arrive_turn: 418, kind: "Order" }],
    events: [{ id: 7, turn: 418, year: 1, kind: "FirstSignal", tier: 3, text: "Heard.", colony: null, hero: null, body: null, star: 1 }],
  };

  it("round-trips header, star states and the JSON tail", () => {
    const bytes = encodeCosmosFrame({
      turn: 2 ** 40 + 3,
      count: 2,
      owner: [0, 3],
      development: [0, 200],
      flags: [0, 1 | 4],
      lastHeard: [LAST_HEARD_NEVER, 4],
      tailJson: tail,
    });
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe("TCCF");
    expect(bytes.length).toBe(COSMOS_FRAME_HEADER_BYTES + 2 * 4 + 4 + new TextEncoder().encode(JSON.stringify(tail)).length);
    const frame = decodeCosmosFrame(bytes);
    expect(frame.version).toBe(1);
    expect(frame.turn).toBe(2 ** 40 + 3);
    expect(Array.from(frame.owner)).toEqual([0, 3]);
    expect(Array.from(frame.development)).toEqual([0, 200]);
    expect(Array.from(frame.flags)).toEqual([0, 5]);
    expect(Array.from(frame.lastHeard)).toEqual([255, 4]);
    expect(frame.tail.signals).toEqual(tail.signals);
    expect(frame.tail.pulses[0]?.kind).toBe("Order");
    expect(frame.tail.events[0]?.kind).toBe("FirstSignal");
  });

  it("reads the count at offset 14 and the first record at offset 18", () => {
    const bytes = encodeCosmosFrame({ turn: 1, count: 1, owner: [9], development: [8], flags: [7], lastHeard: [6], tailJson: {} });
    const view = new DataView(bytes.buffer);
    expect(view.getUint16(4, true)).toBe(1);
    expect(view.getUint32(14, true)).toBe(1);
    expect(Array.from(bytes.subarray(18, 22))).toEqual([9, 8, 7, 6]);
  });

  it("rejects bad magic, short headers, truncated records and broken tails", () => {
    const good = encodeCosmosFrame({ turn: 1, count: 2, owner: [1, 1], development: [1, 1], flags: [1, 1], lastHeard: [1, 1], tailJson: tail });
    expect(() => decodeCosmosFrame(good.subarray(0, 10))).toThrow(/header/);
    const wrong = good.slice();
    wrong[0] = 0x58;
    expect(() => decodeCosmosFrame(wrong)).toThrow(/TCCF/);
    expect(() => decodeCosmosFrame(good.subarray(0, 22))).toThrow(/2 stars/);
    const broken = good.slice(0, good.length - 3);
    expect(() => decodeCosmosFrame(broken)).toThrow(/tail/);
  });

  it("decodes the galaxy fixture consistently with its stars", () => {
    const frame = fixtureGalaxyFrame();
    expect(frame.count).toBe(fixtureStars().count);
    expect(frame.turn).toBe(420);
    expect(fixtureGalaxyFrameBytes().length).toBeGreaterThan(COSMOS_FRAME_HEADER_BYTES + frame.count * 4);
    expect(frame.owner[0]).toBe(1);
    expect(frame.lastHeard[0]).toBe(0);
    for (let index = 0; index < frame.count; index += 1) {
      if ((frame.owner[index] ?? 0) === 0) expect(frame.lastHeard[index]).toBe(LAST_HEARD_NEVER);
    }
    expect(frame.tail.signals.length).toBeGreaterThan(0);
  });
});

describe("last-heard buckets", () => {
  it("puts an age of 2^(b-1) to 2^b - 1 turns in bucket b", () => {
    expect(lastHeardBucket(0)).toBe(0);
    expect(lastHeardBucket(1)).toBe(1);
    expect(lastHeardBucket(2)).toBe(2);
    expect(lastHeardBucket(3)).toBe(2);
    expect(lastHeardBucket(4)).toBe(3);
    expect(lastHeardBucket(1000)).toBe(10);
    expect(lastHeardBucket(-1)).toBe(LAST_HEARD_NEVER);
  });

  it("maps a bucket back to the range it stands for", () => {
    expect(lastHeardTurns(0)).toEqual({ minTurns: 0, maxTurns: 0 });
    expect(lastHeardTurns(3)).toEqual({ minTurns: 4, maxTurns: 7 });
    expect(lastHeardTurns(LAST_HEARD_NEVER)).toBeNull();
    for (const age of [1, 5, 17, 300, 9999]) {
      const range = lastHeardTurns(lastHeardBucket(age));
      expect(range && age >= range.minTurns && age <= range.maxTurns).toBe(true);
    }
  });
});
