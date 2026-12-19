import type { StoryEventKind } from "./contract";

export const STORY_EVENT_TIERS: Readonly<Partial<Record<StoryEventKind, 1 | 2 | 3>>> = {
  Singularity: 1,
  Breakout: 1,
  Contact: 1,
  MachineStage: 2,
  Tripwire: 2,
  MachineShutdown: 2,
};

export interface StoryBannerView {
  overline: string;
  title: string;
  text: string;
  tone: "gold" | "bad" | "neutral";
}

export function storyBannerView(kind: string, text: string): StoryBannerView | null {
  switch (kind) {
    case "Singularity":
      return { overline: "The Machine", title: "The Singularity", text, tone: "gold" };
    case "Breakout":
      return { overline: "The box", title: "The Machine broke out alone", text, tone: "bad" };
    case "Contact":
      return { overline: "The box", title: "A signal from the box", text, tone: "gold" };
    default:
      return null;
  }
}
