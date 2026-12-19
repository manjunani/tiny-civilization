import type { PanelInputs } from "../source";
import {
  inspectorPanelModel,
  tickerPanelModel,
  timePanelModel,
  type InspectorPanelModel,
  type TickerPanelModel,
  type TimePanelModel,
} from "./models";

export const BANNER_MS = 6500;

export interface PanelModels {
  time: TimePanelModel;
  ticker: TickerPanelModel;
  inspector: InspectorPanelModel;
}

export class BannerClock {
  private nonce: number | null = null;
  private firstSeen = 0;

  visible(nonce: number | null, now: number): boolean {
    if (nonce === null) return false;
    if (nonce !== this.nonce) {
      this.nonce = nonce;
      this.firstSeen = now;
    }
    return now - this.firstSeen < BANNER_MS;
  }

  expiresAt(): number | null {
    return this.nonce === null ? null : this.firstSeen + BANNER_MS;
  }
}

export function buildPanelModels(inputs: PanelInputs, note: string | null, bannerVisible: boolean): PanelModels {
  return {
    time: timePanelModel({ ...inputs.time, note }),
    ticker: tickerPanelModel({ ...inputs.ticker, banner: bannerVisible ? inputs.ticker.banner : null }),
    inspector: inspectorPanelModel(inputs.inspector),
  };
}
