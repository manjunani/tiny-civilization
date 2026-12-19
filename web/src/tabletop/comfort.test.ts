import { describe, expect, it } from "vitest";
import {
  clampLift,
  clampTilt,
  COMFORT_EASE_MS,
  easeComfort,
  FINGERTIP_RELEASE_M,
  FINGERTIP_TOUCH_M,
  FingertipTap,
  FLASH_MS,
  FlashLimiter,
  LIFT_MAX_M,
  MAX_FLASH_HZ,
  MAX_FLASH_INTENSITY,
  nextLift,
  nextTilt,
  TILT_MAX_DEG,
} from "./comfort";
import {
  menuItemAt,
  MenuPress,
  PALM_DOWN_GRACE_MS,
  PALM_UP_DWELL_MS,
  palmNormal,
  PalmUpDetector,
  WRIST_MENU_ACTIONS,
  wristMenuLayout,
  wristMenuSize,
} from "./wristMenu";

const LEFT_PALM_DOWN = { wrist: { x: 0, y: 1, z: 0 }, indexMetacarpal: { x: 0.02, y: 1, z: -0.07 }, pinkyMetacarpal: { x: -0.02, y: 1, z: -0.06 } };
const RIGHT_PALM_DOWN = { wrist: { x: 0, y: 1, z: 0 }, indexMetacarpal: { x: -0.02, y: 1, z: -0.07 }, pinkyMetacarpal: { x: 0.02, y: 1, z: -0.06 } };

function flipped(joints: typeof LEFT_PALM_DOWN): typeof LEFT_PALM_DOWN {
  const flip = (point: { x: number; y: number; z: number }) => ({ x: -point.x, y: 2 - point.y, z: point.z });
  return { wrist: flip(joints.wrist), indexMetacarpal: flip(joints.indexMetacarpal), pinkyMetacarpal: flip(joints.pinkyMetacarpal) };
}

describe("wrist menu gesture", () => {
  it("reads the palm normal for each hand", () => {
    expect(palmNormal(LEFT_PALM_DOWN, "left")?.y).toBeCloseTo(-1, 6);
    expect(palmNormal(RIGHT_PALM_DOWN, "right")?.y).toBeCloseTo(-1, 6);
    expect(palmNormal(flipped(LEFT_PALM_DOWN), "left")?.y).toBeCloseTo(1, 6);
    expect(palmNormal({ wrist: { x: 0, y: 0, z: 0 }, indexMetacarpal: { x: 0, y: 0, z: 0 }, pinkyMetacarpal: { x: 0, y: 0, z: 0 } }, "left")).toBeNull();
  });

  it("opens only after the palm stays up for the dwell", () => {
    const detector = new PalmUpDetector();
    const up = { x: 0, y: 1, z: 0 };
    expect(detector.update(up, 0)).toBe(false);
    expect(detector.update(up, PALM_UP_DWELL_MS - 1)).toBe(false);
    expect(detector.update(up, PALM_UP_DWELL_MS)).toBe(true);
  });

  it("does not open from a palm that flickers up", () => {
    const detector = new PalmUpDetector();
    for (let t = 0; t < 2000; t += 100) detector.update(t % 200 === 0 ? { x: 0, y: 1, z: 0 } : { x: 0, y: -1, z: 0 }, t);
    expect(detector.isOpen).toBe(false);
  });

  it("holds through a short dip and closes when the palm turns away", () => {
    const detector = new PalmUpDetector();
    detector.update({ x: 0, y: 1, z: 0 }, 0);
    detector.update({ x: 0, y: 1, z: 0 }, PALM_UP_DWELL_MS);
    const tilted = { x: 0.8, y: 0.6, z: 0 };
    expect(detector.update(tilted, 400)).toBe(true);
    const down = { x: 0, y: -1, z: 0 };
    expect(detector.update(down, 500)).toBe(true);
    expect(detector.update(down, 500 + PALM_DOWN_GRACE_MS)).toBe(false);
    expect(detector.update(null, 900)).toBe(false);
  });

  it("lays out exit, recenter, panels and scale tier without overlaps", () => {
    const items = wristMenuLayout();
    expect(items.map((item) => item.action)).toEqual(WRIST_MENU_ACTIONS.map((entry) => entry.action));
    expect(items.map((item) => item.action)).toEqual(expect.arrayContaining(["exit", "recenter", "panels", "tier"]));
    for (const a of items) {
      for (const b of items) {
        if (a === b) continue;
        const apart = Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= (a.height + b.height) / 2;
        expect(apart).toBe(true);
      }
    }
    const size = wristMenuSize(items);
    expect(size.width).toBeLessThan(0.2);
    expect(size.height).toBeLessThan(0.1);
  });

  it("presses a button once per touch", () => {
    const items = wristMenuLayout();
    const exit = items.find((item) => item.action === "exit");
    if (!exit) throw new Error("no exit");
    expect(menuItemAt(items, { x: exit.x, y: exit.y, z: 0.05 })).toBeNull();
    const press = new MenuPress();
    expect(press.update(items, { x: exit.x, y: exit.y, z: 0.01 })?.action).toBe("exit");
    expect(press.update(items, { x: exit.x, y: exit.y, z: 0.005 })).toBeNull();
    expect(press.update(items, { x: exit.x, y: exit.y, z: 0.04 })).toBeNull();
    expect(press.update(items, { x: exit.x, y: exit.y, z: 0.01 })?.action).toBe("exit");
  });
});

describe("comfort", () => {
  it("caps the lift at 30 cm and the tilt at 20 degrees", () => {
    expect(clampLift(0.5)).toBe(LIFT_MAX_M);
    expect(clampLift(-1)).toBe(0);
    expect(clampTilt(45)).toBe(TILT_MAX_DEG);
    expect(clampTilt(Number.NaN)).toBe(0);
  });

  it("steps the lift and tilt and wraps back to rest", () => {
    const lifts = [0];
    for (let step = 0; step < 4; step += 1) lifts.push(nextLift(lifts[lifts.length - 1] as number));
    expect(lifts.map((value) => Math.round(value * 100))).toEqual([0, 10, 20, 30, 0]);
    expect([nextTilt(0), nextTilt(10), nextTilt(20)]).toEqual([10, 20, 0]);
  });

  it("eases the lift and tilt over about 150 ms", () => {
    const once = easeComfort({ lift: 0, tiltDeg: 0 }, { lift: 0.2, tiltDeg: 20 }, COMFORT_EASE_MS);
    expect(once.lift).toBeGreaterThan(0.18);
    expect(once.lift).toBeLessThan(0.2);
    let pose = once;
    for (let frame = 0; frame < 40; frame += 1) pose = easeComfort(pose, { lift: 0.2, tiltDeg: 20 }, 14);
    expect(pose).toEqual({ lift: 0.2, tiltDeg: 20 });
  });

  it("taps once when a fingertip touches the table and again only after lifting", () => {
    const tap = new FingertipTap();
    expect(tap.update(0.05)).toBe(false);
    expect(tap.update(FINGERTIP_TOUCH_M)).toBe(true);
    expect(tap.update(0.002)).toBe(false);
    expect(tap.update(FINGERTIP_RELEASE_M - 0.001)).toBe(false);
    expect(tap.update(0.01)).toBe(false);
    expect(tap.update(FINGERTIP_RELEASE_M)).toBe(false);
    expect(tap.update(0.01)).toBe(true);
    expect(tap.update(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe("FlashLimiter", () => {
  it("never flashes more than three times a second", () => {
    const limiter = new FlashLimiter();
    let fired = 0;
    for (let t = 0; t < 1000; t += 10) if (limiter.trigger(t)) fired += 1;
    expect(fired).toBeLessThanOrEqual(MAX_FLASH_HZ);
    expect(fired).toBeGreaterThan(0);
  });

  it("keeps each flash a soft pulse under the intensity cap", () => {
    const limiter = new FlashLimiter();
    limiter.trigger(0, 5);
    let peak = 0;
    for (let t = 0; t <= FLASH_MS; t += 5) peak = Math.max(peak, limiter.intensity(t));
    expect(peak).toBeLessThanOrEqual(MAX_FLASH_INTENSITY);
    expect(peak).toBeGreaterThan(MAX_FLASH_INTENSITY * 0.95);
    expect(limiter.intensity(0)).toBe(0);
    expect(limiter.intensity(FLASH_MS)).toBe(0);
  });

  it("produces at most three bright peaks a second even when hammered", () => {
    const limiter = new FlashLimiter();
    let peaks = 0;
    let rising = false;
    let last = 0;
    for (let t = 0; t < 3000; t += 4) {
      limiter.trigger(t);
      const value = limiter.intensity(t);
      if (value > last) rising = true;
      else if (rising && value < last) {
        peaks += 1;
        rising = false;
      }
      last = value;
    }
    expect(peaks).toBeLessThanOrEqual(MAX_FLASH_HZ * 3);
  });
});
