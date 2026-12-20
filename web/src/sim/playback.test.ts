import { describe, expect, it } from "vitest";
import { advancePlayhead, clampLag, estimateTickRate, isPlaybackSpeed, PlaybackBuffer, secondsBehind } from "./playback";

interface TestFrame {
  tick: number;
  events: number[];
}

const merge = (older: TestFrame, newer: TestFrame): TestFrame => ({ tick: newer.tick, events: [...older.events, ...newer.events] });

describe("playback speed math", () => {
  it("moves the playhead by speed times the server tick rate", () => {
    expect(advancePlayhead(100, 200, 1000, 0.5, 4)).toBe(102);
    expect(advancePlayhead(100, 200, 1000, 1, 4)).toBe(104);
    expect(advancePlayhead(100, 200, 500, 4, 4)).toBe(108);
  });

  it("never runs past the live edge", () => {
    expect(advancePlayhead(198, 200, 1000, 4, 4)).toBe(200);
  });

  it("keeps the lag bounded", () => {
    expect(clampLag(0, 10_000, 4, 180)).toBe(10_000 - 720);
    expect(clampLag(9_900, 10_000, 4, 180)).toBe(9_900);
  });

  it("smooths the measured tick rate", () => {
    expect(estimateTickRate(0, 8, 2000)).toBe(4);
    expect(estimateTickRate(4, 16, 2000)).toBeCloseTo(4.8);
    expect(estimateTickRate(4, 0, 1000)).toBe(4);
    expect(estimateTickRate(4, 5, 0)).toBe(4);
  });

  it("reports seconds behind live", () => {
    expect(secondsBehind(90, 100, 5)).toBe(2);
    expect(secondsBehind(100, 100, 5)).toBe(0);
  });

  it("accepts only the offered speeds", () => {
    expect(isPlaybackSpeed(2)).toBe(true);
    expect(isPlaybackSpeed(3)).toBe(false);
  });
});

describe("playback buffer", () => {
  it("passes frames straight through at 1x", () => {
    const buffer = new PlaybackBuffer<TestFrame>(merge);
    buffer.push({ tick: 10, events: [1] }, 0);
    expect(buffer.take(0)).toEqual({ tick: 10, events: [1] });
    buffer.push({ tick: 14, events: [2] }, 1000);
    expect(buffer.take(1000)?.tick).toBe(14);
  });

  it("holds frames back at half speed and catches up at 4x without losing events", () => {
    const buffer = new PlaybackBuffer<TestFrame>(merge);
    buffer.push({ tick: 0, events: [] }, 0);
    buffer.take(0);
    buffer.setSpeed(0.5);
    for (let second = 1; second <= 4; second += 1) buffer.push({ tick: second * 4, events: [second] }, second * 1000);
    expect(buffer.take(4000)?.tick).toBe(8);
    expect(buffer.behind()).toBeCloseTo(2);
    buffer.setSpeed(4);
    const caught = buffer.take(5000);
    expect(caught).toEqual({ tick: 16, events: [3, 4] });
    expect(buffer.behind()).toBe(0);
  });

  it("stays at live at 1x even when the measured rate lags the server", () => {
    const buffer = new PlaybackBuffer<TestFrame>(merge);
    buffer.push({ tick: 0, events: [] }, 0);
    buffer.take(0);
    buffer.push({ tick: 50, events: [1] }, 10);
    expect(buffer.take(10)?.tick).toBe(50);
    expect(buffer.behind()).toBe(0);
  });

  it("keeps a constant lag at 1x after slowing down, until asked to catch up", () => {
    const buffer = new PlaybackBuffer<TestFrame>(merge);
    buffer.push({ tick: 0, events: [] }, 0);
    buffer.take(0);
    buffer.setSpeed(0.5);
    buffer.push({ tick: 4, events: [1] }, 1000);
    buffer.take(1000);
    buffer.setSpeed(1);
    buffer.push({ tick: 8, events: [2] }, 2000);
    expect(buffer.take(2000)?.tick).toBe(4);
    expect(buffer.behind()).toBeCloseTo(0.5);
  });

  it("coalesces the oldest frames when the buffer is full", () => {
    const buffer = new PlaybackBuffer<TestFrame>(merge, 3);
    buffer.push({ tick: 0, events: [] }, 0);
    buffer.take(0);
    buffer.setSpeed(0.5);
    for (let index = 1; index <= 5; index += 1) buffer.push({ tick: index, events: [index] }, 0);
    expect(buffer.size).toBe(3);
    buffer.setSpeed(4);
    expect(buffer.take(10_000)).toEqual({ tick: 5, events: [1, 2, 3, 4, 5] });
  });

  it("starts over when the world restarts", () => {
    const buffer = new PlaybackBuffer<TestFrame>(merge);
    buffer.push({ tick: 500, events: [] }, 0);
    buffer.take(0);
    buffer.push({ tick: 2, events: [9] }, 100);
    expect(buffer.take(100)).toEqual({ tick: 2, events: [9] });
  });
});
