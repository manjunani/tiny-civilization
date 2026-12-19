import { describe, expect, it } from "vitest";
import { useCivStore } from "../store";
import { eventTier } from "../sim/eventTiers";
import type { CosmosEvent } from "./contract";
import { asCivEvent, cosmosController, eonsSpeedForKey, freshCosmosEvents } from "./controller";
import { fixtureCosmos } from "./fixtures";
import { useCosmosStore } from "./store";

const event = (id: number, kind: CosmosEvent["kind"]): CosmosEvent => ({ id, turn: id, year: id, kind, tier: 2, text: `${kind} ${id}`, colony: null, hero: null, body: null, star: null });

describe("cosmos controller", () => {
  it("maps keys 1 to 4 onto the Eons speeds", () => {
    expect([1, 2, 3, 4].map((key) => eonsSpeedForKey(String(key)))).toEqual([1, 5, 20, 100]);
    expect(eonsSpeedForKey("5")).toBeNull();
    expect(eonsSpeedForKey("x")).toBeNull();
  });

  it("keeps only unseen events in id order", () => {
    expect(freshCosmosEvents([event(5, "Launch"), event(3, "Launch"), event(9, "TypeReached")], 4).map((entry) => entry.id)).toEqual([5, 9]);
  });

  it("tiers the new kinds: each type is a banner", () => {
    expect(eventTier("TypeReached")).toBe(1);
    expect(eventTier("ForkGate")).toBe(1);
    expect(eventTier("ColonyFounded")).toBe(2);
    expect(eventTier("Launch")).toBe(3);
    expect(asCivEvent(event(4, "Secession"))).toMatchObject({ id: 4, tick: 4, kind: "Secession", citizens: [] });
  });

  it("turns Eons snapshots into banners once and follows the new type", () => {
    useCosmosStore.getState().reset();
    useCivStore.setState({ banners: [], toasts: [], titleOpen: false });
    const view = { ...fixtureCosmos(2), events: [event(10, "TypeReached"), event(11, "ColonyFounded")] };
    cosmosController.handle({ type: "cosmos", cosmos: view, preview: false });
    cosmosController.handle({ type: "cosmos", cosmos: view, preview: false });
    expect(useCivStore.getState().banners.map((banner) => banner.event.id)).toEqual([10]);
    expect(useCivStore.getState().toasts.map((toast) => toast.event.id)).toEqual([11]);
    expect(useCosmosStore.getState().scale.view).toBe("system");
    expect(useCosmosStore.getState().history.at(-1)).toEqual({ year: view.year, milli: view.kardashev.milli });
    cosmosController.reset();
  });
});
