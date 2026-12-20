import { describe, expect, it } from "vitest";
import type { CivEvent } from "../sim/types";
import { chronicleRows, humanizeTitle, latestChronicleLine, matchChronicleEvent, yearOfTick } from "./chronicleText";

describe("chronicle text", () => {
  it("turns raw enum titles into words", () => {
    expect(humanizeTitle("CropFailure")).toBe("Crop failure");
    expect(humanizeTitle("SettlementFounded")).toBe("Settlement founded");
    expect(humanizeTitle("A leader is chosen")).toBe("A leader is chosen");
    expect(humanizeTitle("")).toBe("");
  });

  it("orders rows newest first with a year", () => {
    const rows = chronicleRows([
      { tick: 10, era: "Stone", title: "Founding", text: "Thornmoor is founded." },
      { tick: 3000, era: "Agrarian", title: "CropFailure", text: "" },
    ]);
    expect(rows.map((row) => row.title)).toEqual(["Crop failure", "Founding"]);
    expect(rows[0]?.year).toBe(5);
    expect(yearOfTick(719)).toBe(1);
  });

  it("builds a subtitle line from the newest entry", () => {
    expect(latestChronicleLine([])).toBeNull();
    expect(latestChronicleLine([{ tick: 800, era: "Stone", title: "Founding", text: "Thornmoor is founded." }])).toBe("Year 2: Thornmoor is founded.");
  });
});

function event(id: number, tick: number, kind: CivEvent["kind"], text: string, x = 10, y = 12): CivEvent {
  return { id, tick, kind, text, citizens: [], x, y };
}

describe("matching a chronicle entry to an event", () => {
  const events = [
    event(1, 700, "Birth", "Ama was born to Ilo and Pev"),
    event(2, 710, "SettlementFounded", "Thornmoor was founded by the river", 40, 20),
    event(3, 712, "Death", "Ruk died of hunger at 61"),
    event(4, 900, "SettlementFounded", "Stonemere was founded", 0, 0),
  ];

  it("prefers shared words near the same tick", () => {
    expect(matchChronicleEvent({ tick: 712, title: "SettlementFounded", text: "Thornmoor rose by the river." }, events)?.id).toBe(2);
  });

  it("takes an event at the very same tick without shared words", () => {
    expect(matchChronicleEvent({ tick: 700, title: "Quiet", text: "" }, events)?.id).toBe(1);
  });

  it("skips events with no place and events too far away", () => {
    expect(matchChronicleEvent({ tick: 900, title: "SettlementFounded", text: "Stonemere was founded" }, events)).toBeNull();
    expect(matchChronicleEvent({ tick: 5000, title: "Thornmoor", text: "" }, events)).toBeNull();
  });
});
