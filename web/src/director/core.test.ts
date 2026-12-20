import { describe, expect, it } from "vitest";
import type { CivEvent } from "../sim/types";
import {
  GLIDE_MS,
  HOLD_MS,
  IDLE_GAP_MS,
  initialMachine,
  MANUAL_QUIET_MS,
  RETURN_MS,
  REVISIT_COOLDOWN_MS,
  selectTarget,
  skipVerdict,
  stepDirector,
  type DirectorInput,
  type DirectorMachine,
} from "./core";
import type { Hotspot } from "./drama";

function spot(key: string, score: number, kind = "Death", agent = false): Hotspot {
  const event: CivEvent = { id: score, tick: 0, kind: kind as CivEvent["kind"], text: kind, citizens: [], x: 1, y: 1 };
  return { key, x: score, y: score, score, event, agent };
}

const quiet = { lastManualMoveAt: Number.NEGATIVE_INFINITY, following: false, home: { x: 50, y: 50 } };

function input(now: number, hotspots: Hotspot[], extra: Partial<DirectorInput> = {}): DirectorInput {
  return { now, hotspots, ...quiet, ...extra };
}

describe("target selection", () => {
  it("picks the biggest hotspot above the threshold", () => {
    expect(selectTarget([spot("a", 3), spot("b", 9), spot("c", 6)], {}, 0)?.key).toBe("b");
    expect(selectTarget([spot("a", 3)], {}, 0)).toBeNull();
  });

  it("does not revisit a place during its cooldown", () => {
    expect(selectTarget([spot("b", 9), spot("c", 6)], { b: 0 }, 1000)?.key).toBe("c");
    expect(selectTarget([spot("b", 9), spot("c", 6)], { b: 0 }, REVISIT_COOLDOWN_MS)?.key).toBe("b");
  });

  it("prefers agents and life stories on near ties", () => {
    expect(selectTarget([spot("a", 10, "Birth"), spot("b", 9.5, "AgentSaid", true)], {}, 0)?.key).toBe("b");
    expect(selectTarget([spot("a", 10, "Birth"), spot("b", 9.5, "Exiled")], {}, 0)?.key).toBe("b");
    expect(selectTarget([spot("a", 20, "Birth"), spot("b", 9.5, "AgentSaid", true)], {}, 0)?.key).toBe("a");
  });
});

describe("director state machine", () => {
  it("glides to drama, holds with a caption, then returns home", () => {
    let machine: DirectorMachine = initialMachine(0);
    let step = stepDirector(machine, input(0, [spot("b", 9)]));
    expect(step.machine.phase).toBe("glide");
    expect(step.actions[0]).toMatchObject({ type: "focus", x: 9, y: 9 });
    machine = step.machine;
    expect(stepDirector(machine, input(GLIDE_MS - 1, [])).actions).toEqual([]);
    step = stepDirector(machine, input(GLIDE_MS, []));
    expect(step.machine.phase).toBe("hold");
    expect(step.actions[0]).toMatchObject({ type: "caption" });
    machine = step.machine;
    step = stepDirector(machine, input(GLIDE_MS + HOLD_MS, [spot("b", 9)]));
    expect(step.machine.phase).toBe("return");
    expect(step.actions).toEqual([{ type: "clearCaption" }, { type: "return", x: 50, y: 50 }]);
    machine = step.machine;
    step = stepDirector(machine, input(GLIDE_MS + HOLD_MS + RETURN_MS, []));
    expect(step.machine.phase).toBe("idle");
    machine = step.machine;
    expect(stepDirector(machine, input(GLIDE_MS + HOLD_MS + RETURN_MS + IDLE_GAP_MS - 1, [spot("c", 8)])).machine.phase).toBe("idle");
    expect(stepDirector(machine, input(GLIDE_MS + HOLD_MS + RETURN_MS + IDLE_GAP_MS, [spot("c", 8)])).machine.phase).toBe("glide");
  });

  it("chains to the next drama after a hold instead of returning", () => {
    const hold: DirectorMachine = { phase: "hold", since: 0, target: spot("b", 9), visited: { b: 0 } };
    const step = stepDirector(hold, input(HOLD_MS, [spot("b", 9), spot("c", 7)]));
    expect(step.machine.phase).toBe("glide");
    expect(step.machine.target?.key).toBe("c");
  });

  it("cuts away mid-hold for a much bigger moment", () => {
    const hold: DirectorMachine = { phase: "hold", since: 0, target: spot("b", 5), visited: { b: 0 } };
    expect(stepDirector(hold, input(1000, [spot("c", 8)])).machine.phase).toBe("hold");
    const step = stepDirector(hold, input(1000, [spot("c", 12)]));
    expect(step.machine.target?.key).toBe("c");
    expect(step.actions[0]).toEqual({ type: "clearCaption" });
  });

  it("yields to manual input and resumes after a quiet spell", () => {
    const hold: DirectorMachine = { phase: "hold", since: 0, target: spot("b", 9), visited: {} };
    let step = stepDirector(hold, input(5000, [spot("c", 9)], { lastManualMoveAt: 4000 }));
    expect(step.machine.phase).toBe("manual");
    expect(step.actions).toEqual([{ type: "clearCaption" }]);
    expect(stepDirector(step.machine, input(4000 + MANUAL_QUIET_MS - 1, [spot("c", 9)], { lastManualMoveAt: 4000 })).machine.phase).toBe("manual");
    step = stepDirector(step.machine, input(4000 + MANUAL_QUIET_MS, [spot("c", 9)], { lastManualMoveAt: 4000 }));
    expect(step.machine.phase).toBe("idle");
  });

  it("stays manual while the viewer follows a citizen", () => {
    const step = stepDirector(initialMachine(0), input(100_000, [spot("c", 9)], { following: true }));
    expect(step.machine.phase).toBe("manual");
  });

  it("goes straight to idle after a hold when there is no home", () => {
    const hold: DirectorMachine = { phase: "hold", since: 0, target: spot("b", 9), visited: { b: 0 } };
    expect(stepDirector(hold, input(HOLD_MS, [], { home: null })).machine.phase).toBe("idle");
  });
});

describe("skip to the next drama", () => {
  it("stops on a spike or after five years", () => {
    expect(skipVerdict({ startTick: 0, tick: 100, ticksPerYear: 720, burst: 2 })).toBe("continue");
    expect(skipVerdict({ startTick: 0, tick: 100, ticksPerYear: 720, burst: 8 })).toBe("spike");
    expect(skipVerdict({ startTick: 0, tick: 3600, ticksPerYear: 720, burst: 0 })).toBe("cap");
  });
});
