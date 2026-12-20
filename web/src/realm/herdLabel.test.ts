import { describe, expect, it } from "vitest";
import { herdLabel } from "./mapShapes";

describe("herd hover label", () => {
  it("names wild herds by animal and size", () => {
    expect(herdLabel({ kind: "Reindeer", size: 12, tamed_by: null }, [])).toBe("Wild reindeer herd (12)");
    expect(herdLabel({ kind: "Horses", size: 7, tamed_by: null }, [])).toBe("Wild horse herd (7)");
  });

  it("names the settlement that tamed a herd", () => {
    expect(herdLabel({ kind: "Llamas", size: 5, tamed_by: 3 }, [{ id: 3, name: "Cuzco" }])).toBe("Llama herd tamed by Cuzco (5)");
    expect(herdLabel({ kind: "Goats", size: 4, tamed_by: 9 }, [])).toBe("Tamed goat herd (4)");
  });
});
