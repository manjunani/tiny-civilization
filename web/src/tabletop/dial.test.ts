import { describe, expect, it, vi } from "vitest";
import {
  detentAngle,
  detentForState,
  dialDetents,
  dialModeFor,
  EONS_DETENTS,
  EONS_READY_DETENTS,
  HUMAN_DETENTS,
  ORIGIN_DETENTS,
  wrapDegrees,
} from "./dialDetents";
import { CONFIRM_WINDOW_MS, DetentConfirm, DialGesture } from "./dialGesture";
import { detentsOf, dialSpeedOf, runDetent, type TabletopActions } from "./source";

function labels(mode: Parameters<typeof dialDetents>[0]): string[] {
  return dialDetents(mode).map((detent) => detent.label);
}

function fakeActions(): TabletopActions & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    select: (id) => calls.push(`select:${id}`),
    follow: (id) => calls.push(`follow:${id}`),
    setSpeed: (speed) => calls.push(`speed:${speed}`),
    pause: () => calls.push("pause"),
    play: () => calls.push("play"),
    inspectOrganism: () => calls.push("inspect"),
    clearOrganism: () => calls.push("clear"),
    setEonsSpeed: (speed) => calls.push(`eons:${speed}`),
    enterEons: () => calls.push("enterEons"),
    stepScale: (delta) => calls.push(`step:${delta}`),
    cycleScale: () => calls.push("cycle"),
  };
}

describe("dial detents per mode", () => {
  it("offers Pause to Ages for people, plus Epochs in Origin", () => {
    expect(labels("human")).toEqual(["Pause", "Live", "Days", "Years", "Ages"]);
    expect(labels("origin")).toEqual(["Pause", "Live", "Days", "Years", "Ages", "Epochs"]);
  });

  it("adds an Eons detent past Type I that needs confirming", () => {
    expect(labels("eonsReady")).toEqual(["Pause", "Live", "Days", "Years", "Ages", "Eons"]);
    const eons = EONS_READY_DETENTS.at(-1);
    expect(eons?.kind).toBe("enterEons");
    expect(eons?.confirm).toBe(true);
    expect(HUMAN_DETENTS.some((detent) => detent.confirm)).toBe(false);
  });

  it("turns into turns a second once in Eons", () => {
    expect(labels("eons")).toEqual(["Pause", "1 turn/s", "5 turns/s", "20 turns/s", "100 turns/s"]);
    expect(EONS_DETENTS.slice(1).every((detent) => detent.kind === "eons")).toBe(true);
  });

  it("picks the mode from origin, eons and Type I", () => {
    expect(dialModeFor({ origin: true, eons: true, eonsReady: true })).toBe("origin");
    expect(dialModeFor({ origin: false, eons: true, eonsReady: false })).toBe("eons");
    expect(dialModeFor({ origin: false, eons: false, eonsReady: true })).toBe("eonsReady");
    expect(dialModeFor({ origin: false, eons: false, eonsReady: false })).toBe("human");
    expect(detentsOf({ origin: false, eons: false, eonsReady: true })).toBe(EONS_READY_DETENTS);
    expect(detentsOf({ origin: true, eons: false, eonsReady: false })).toBe(ORIGIN_DETENTS);
  });

  it("never reads the state as the Eons detent and reads eons speed in Eons", () => {
    expect(detentForState(EONS_READY_DETENTS, 256, true)).toBe(4);
    expect(detentForState(EONS_READY_DETENTS, 9999, true)).toBe(4);
    expect(detentForState(EONS_DETENTS, dialSpeedOf({ eons: true, speed: 16, eonsSpeed: 20 }), true)).toBe(3);
    expect(detentForState(EONS_DETENTS, 100, false)).toBe(0);
  });

  it("runs each detent kind through the matching action", () => {
    const actions = fakeActions();
    for (const detent of [...EONS_READY_DETENTS, ...EONS_DETENTS.slice(2, 3), ...ORIGIN_DETENTS.slice(-1)]) runDetent(actions, detent);
    expect(actions.calls).toEqual(["pause", "speed:1", "speed:16", "speed:64", "speed:256", "enterEons", "eons:5", "speed:2000"]);
  });
});

describe("DialGesture", () => {
  it("steps detent by detent as the hand turns around the dial", () => {
    const gesture = new DialGesture(5);
    gesture.grab(10, 2);
    expect(gesture.move(25)).toBeNull();
    expect(gesture.move(40)).toEqual({ index: 3, crossed: 1 });
    expect(gesture.move(160)).toEqual({ index: 4, crossed: 1 });
    expect(gesture.release()).toBe(4);
    expect(gesture.grabbing).toBe(false);
  });

  it("follows the turn, not the absolute hand angle", () => {
    const gesture = new DialGesture(5);
    gesture.grab(-90, 0);
    const step = gesture.move(-30);
    expect(step).toEqual({ index: 1, crossed: 1 });
  });

  it("unwraps across the back of the dial and clamps at the ends", () => {
    const gesture = new DialGesture(6);
    gesture.grab(170, 5);
    expect(gesture.move(-170)).toBeNull();
    expect(gesture.currentIndex).toBe(5);
    gesture.release();
    gesture.grab(0, 0);
    expect(gesture.move(-120)).toBeNull();
    expect(gesture.currentIndex).toBe(0);
    expect(gesture.move(-60)).toEqual({ index: 1, crossed: 1 });
    expect(gesture.move(60)).toEqual({ index: 4, crossed: 3 });
  });

  it("reports several crossed detents in one fast turn for the haptic ticks", () => {
    const gesture = new DialGesture(5);
    gesture.grab(0, 0);
    expect(gesture.move(170)).toEqual({ index: 3, crossed: 3 });
  });

  it("ignores moves before a grab and syncs to the sim state between grabs", () => {
    const gesture = new DialGesture(5);
    expect(gesture.move(40)).toBeNull();
    gesture.sync(3);
    expect(gesture.currentIndex).toBe(3);
    expect(gesture.currentAngle).toBe(detentAngle(3, 5));
    gesture.grab(0, 3);
    gesture.sync(1);
    expect(gesture.currentIndex).toBe(3);
  });

  it("wraps degrees into -180 to 180", () => {
    expect(wrapDegrees(190)).toBe(-170);
    expect(wrapDegrees(-190)).toBe(170);
    expect(wrapDegrees(30)).toBe(30);
  });
});

describe("DetentConfirm", () => {
  it("confirms only a second pinch on the same detent inside the window", () => {
    const confirm = new DetentConfirm();
    confirm.arm(5, 1000);
    expect(confirm.pending(1000 + CONFIRM_WINDOW_MS - 1)).toBe(5);
    expect(confirm.confirm(4, 1200)).toBe(false);
    confirm.arm(5, 2000);
    expect(confirm.confirm(5, 2500)).toBe(true);
    expect(confirm.pending(2600)).toBeNull();
  });

  it("forgets the pending detent after the window", () => {
    const confirm = new DetentConfirm();
    confirm.arm(5, 0);
    expect(confirm.confirm(5, CONFIRM_WINDOW_MS + 1)).toBe(false);
  });
});

describe("Eons through the dial", () => {
  it("arms on the first release and enters on the second", async () => {
    vi.stubGlobal("document", {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    });
    try {
      const { Dial3D } = await import("./xr/dial3d");
      const dial = new Dial3D();
      dial.setDetents(EONS_READY_DETENTS, 4, 0);
      dial.group.updateMatrixWorld();
      const point = { x: Math.sin((120 * Math.PI) / 180) * 0.05, y: 0.03, z: -Math.cos((120 * Math.PI) / 180) * 0.05 };
      dial.grab({ x: Math.sin((60 * Math.PI) / 180) * 0.05, y: 0.03, z: -Math.cos((60 * Math.PI) / 180) * 0.05 });
      expect(dial.move(point)).toEqual({ index: 5, crossed: 1 });
      expect(dial.release(100)).toEqual({ kind: "arm", index: 5 });
      dial.setDetents(EONS_READY_DETENTS, 4, 200);
      expect(dial.index).toBe(5);
      dial.grab(point);
      expect(dial.release(400)).toEqual({ kind: "confirm", index: 5 });
      dial.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
