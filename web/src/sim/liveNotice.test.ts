import { describe, expect, it } from "vitest";
import { ACTIVITY_INTERVAL_MS, BUDGET_REACHED, activityDue, budgetRefusal, budgetSpent, serverNotice } from "./liveNotice";

describe("server notices", () => {
  it("reads the idle and budget farewells from the spectator socket", () => {
    const idle = { type: "notice", reason: "idle", message: "disconnected after 15 minutes to save bandwidth; reload to watch again" };
    expect(serverNotice(idle)).toEqual({ reason: "idle", message: "Disconnected after 15 minutes to save bandwidth; reload to watch again" });
    expect(serverNotice({ type: "notice", reason: "budget", message: BUDGET_REACHED })?.message).toBe(
      "Daily bandwidth budget reached, back tomorrow (UTC)",
    );
  });

  it("ignores frames, malformed notices and clips long text", () => {
    expect(serverNotice({ type: "frame", frame: {} })).toBeNull();
    expect(serverNotice({ type: "notice", reason: "idle" })).toBeNull();
    expect(serverNotice({ type: "notice", reason: "idle", message: "   " })).toBeNull();
    expect(serverNotice(null)).toBeNull();
    expect(serverNotice({ type: "notice", reason: "x".repeat(99), message: "y".repeat(999) })).toEqual({
      reason: "x".repeat(32),
      message: `Y${"y".repeat(199)}`,
    });
  });

  it("turns a 503 budget refusal into a calm notice and leaves other errors alone", () => {
    const body = { ok: false, error: BUDGET_REACHED, reason: "budget" };
    expect(budgetRefusal(503, body)).toEqual({ reason: "budget", message: "Daily bandwidth budget reached, back tomorrow (UTC)" });
    expect(budgetRefusal(503, { ok: false, reason: "budget" })?.message).toBe("Daily bandwidth budget reached, back tomorrow (UTC)");
    expect(budgetRefusal(503, { ok: false, error: "too many spectators right now" })).toBeNull();
    expect(budgetRefusal(429, body)).toBeNull();
    expect(budgetRefusal(503, null)).toBeNull();
  });

  it("learns from /health that the day's budget is spent", () => {
    expect(budgetSpent({ ok: true, egress: { bytes_today: 10, budget_bytes: 10, level: "exhausted" } })?.reason).toBe("budget");
    expect(budgetSpent({ ok: true, egress: { level: "throttled" } })).toBeNull();
    expect(budgetSpent({ ok: true })).toBeNull();
    expect(budgetSpent("nope")).toBeNull();
  });

  it("tells the server about activity at most once a minute", () => {
    expect(activityDue(null, 0)).toBe(true);
    expect(activityDue(1000, 1000 + ACTIVITY_INTERVAL_MS - 1)).toBe(false);
    expect(activityDue(1000, 1000 + ACTIVITY_INTERVAL_MS)).toBe(true);
  });
});
